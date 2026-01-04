import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0"
import Replicate from "https://esm.sh/replicate@0.25.2"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  let jobId: string | null = null;

  try {
    const REPLICATE_API_TOKEN = Deno.env.get('REPLICATE_API_TOKEN')
    if (!REPLICATE_API_TOKEN) {
      throw new Error('REPLICATE_API_TOKEN is not configured')
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

    // Get user from auth header
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'No authorization header' }),
        { status: 401, headers: corsHeaders }
      )
    }

    const { data: { user }, error: userError } = await supabase.auth.getUser(
      authHeader.replace('Bearer ', '')
    )

    if (userError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: corsHeaders }
      )
    }

    const body = await req.json()
    const { audioUrl, projectId } = body

    console.log('Step 1: Received request with audioUrl:', audioUrl ? audioUrl.substring(0, 50) + '...' : 'MISSING')

    if (!audioUrl) {
      return new Response(
        JSON.stringify({ error: 'Audio URL is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check user credits (10 credits per audio cleanup)
    console.log('Step 2: Checking user credits for user:', user.id)
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('credits_remaining')
      .eq('id', user.id)
      .single()

    if (profileError) {
      console.error('Profile fetch error:', profileError)
      return new Response(
        JSON.stringify({ error: `Failed to fetch profile: ${profileError.message}` }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    console.log('Step 2b: Profile credits:', profile?.credits_remaining)

    if (!profile || profile.credits_remaining < 10) {
      return new Response(
        JSON.stringify({ error: 'Insufficient credits. Need 10 credits for audio cleanup.' }),
        { status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    console.log('Step 3: Creating job record...')

    // Create job record with processing status
    const { data: job, error: jobError } = await supabase
      .from('jobs')
      .insert({
        user_id: user.id,
        project_id: projectId || null,
        type: 'audio-clean',
        status: 'processing',
        input_data: { file_url: audioUrl }
      })
      .select()
      .single()

    if (jobError) {
      console.error('Job creation error:', jobError)
      throw jobError
    }

    console.log('Step 3b: Job created with ID:', job.id)

    // Store job ID for error handling
    jobId = job.id;

    // Deduct credits
    console.log('Step 4: Deducting credits...')
    await supabase
      .from('profiles')
      .update({ credits_remaining: profile.credits_remaining - 10 })
      .eq('id', user.id)

    // Use Replicate playmore/speech-enhancer for audio denoising
    const replicate = new Replicate({ auth: REPLICATE_API_TOKEN })

    console.log('Step 5: Calling Replicate API (playmore/speech-enhancer)...')
    console.log('Audio URL being processed:', audioUrl)

    let output: any;
    
    try {
      output = await replicate.run(
        "playmore/speech-enhancer:de680605b626691a987a46d3c6b672cb411b9e9cca026cfcb946607165391087",
        {
          input: {
            audio: audioUrl,
            model: "mossformer2_se_48k"
          }
        }
      )
    } catch (replicateError: any) {
      console.error('Replicate API error:', replicateError)
      
      // Provide more specific error message
      const errorMessage = replicateError?.response?.data?.detail || 
                          replicateError?.message || 
                          'Audio processing model failed'
      
      // Update job with error
      await supabase.from('jobs').update({
        status: 'failed',
        error_message: `Replicate API error: ${errorMessage}`,
        completed_at: new Date().toISOString()
      }).eq('id', job.id)
      
      throw new Error(`Audio processing failed: ${errorMessage}. Please check that the audio file is accessible and in a supported format (MP3, WAV, FLAC, M4A).`)
    }

    console.log('Audio enhancement output:', output)

    // resemble-enhance returns the cleaned audio URL directly
    const cleanedAudioUrl = typeof output === 'string' ? output : output?.output || output?.audio

    if (!cleanedAudioUrl) {
      throw new Error('No cleaned audio URL returned from model')
    }

    // Update job with results
    await supabase.from('jobs').update({
      status: 'done',
      output_data: { 
        output_url: cleanedAudioUrl,
        model: 'playmore/speech-enhancer',
        denoising: true
      },
      completed_at: new Date().toISOString()
    }).eq('id', job.id)

    // Store cleaned audio as user asset
    await supabase.from('user_assets').insert({
      user_id: user.id,
      project_id: projectId || null,
      filename: `cleaned_audio_${Date.now()}.wav`,
      file_url: cleanedAudioUrl,
      file_type: 'audio',
      storage_path: `cleaned-audio/${user.id}/${job.id}`,
      metadata: {
        source_audio: audioUrl,
        model: 'resemble-ai/resemble-enhance',
        job_id: job.id
      },
      processing_status: 'completed'
    })

    // Send notification
    await supabase.from('notifications').insert({
      user_id: user.id,
      title: 'Audio Cleaned',
      message: 'Your audio has been successfully denoised and enhanced.',
      type: 'success'
    })

    console.log('Audio cleanup completed for job:', job.id)

    return new Response(JSON.stringify({
      success: true,
      job_id: job.id,
      output_url: cleanedAudioUrl,
      message: 'Audio cleaned with noise reduction and enhancement',
      cost_model: 'resemble-ai/resemble-enhance'
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    })

  } catch (error) {
    console.error('Error in simple-audio-clean function:', error)
    
    // Try to update the job as failed if we have a job ID
    if (jobId) {
      try {
        const supabase = createClient(
          Deno.env.get('SUPABASE_URL') ?? '',
          Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
        );
        
        await supabase
          .from('jobs')
          .update({
            status: 'failed',
            error_message: error instanceof Error ? error.message : String(error),
            completed_at: new Date().toISOString()
          })
          .eq('id', jobId);
        
        console.log('Updated job', jobId, 'to failed status');
      } catch (updateError) {
        console.error('Failed to update job status:', updateError);
      }
    }
    
    return new Response(JSON.stringify({ 
      error: error instanceof Error ? error.message : String(error),
      details: 'Audio processing failed'
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500,
    })
  }
})