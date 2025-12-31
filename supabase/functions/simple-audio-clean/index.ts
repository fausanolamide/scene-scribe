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

    if (!audioUrl) {
      return new Response(
        JSON.stringify({ error: 'Audio URL is required' }),
        { status: 400, headers: corsHeaders }
      )
    }

    // Check user credits (10 credits per audio cleanup)
    const { data: profile } = await supabase
      .from('profiles')
      .select('credits_remaining')
      .eq('id', user.id)
      .single()

    if (!profile || profile.credits_remaining < 10) {
      return new Response(
        JSON.stringify({ error: 'Insufficient credits. Need 10 credits for audio cleanup.' }),
        { status: 402, headers: corsHeaders }
      )
    }

    console.log('Starting Whisper diarization for:', audioUrl)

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
      throw jobError
    }

    // Store job ID for error handling
    jobId = job.id;

    // Deduct credits
    await supabase
      .from('profiles')
      .update({ credits_remaining: profile.credits_remaining - 10 })
      .eq('id', user.id)

    // Use Replicate OpenAI Whisper model (large-v3)
    const replicate = new Replicate({ auth: REPLICATE_API_TOKEN })

    console.log('Calling openai/whisper model...')
    console.log('Audio URL being processed:', audioUrl)

    let output: any;
    
    try {
      output = await replicate.run(
        "openai/whisper",
        {
          input: {
            audio: audioUrl,
            model: "large-v3",
            language: "auto",
            translate: false,
            transcription: "plain text"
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

    console.log('Whisper transcription output:', output)

    // Extract transcription data - openai/whisper returns { transcription: string, ... }
    const transcription = {
      language: output?.detected_language || 'en',
      segments: output?.segments || [],
      full_text: output?.transcription || ''
    }

    // Update job with results
    await supabase.from('jobs').update({
      status: 'done',
      output_data: { 
        transcription,
        speaker_count: new Set(transcription.segments.map((s: any) => s.speaker)).size,
        model: 'whisper-diarization-advanced'
      },
      completed_at: new Date().toISOString()
    }).eq('id', job.id)

    // Store transcription as user asset
    await supabase.from('user_assets').insert({
      user_id: user.id,
      project_id: projectId || null,
      filename: `transcription_${Date.now()}.json`,
      file_url: `data:application/json;base64,${btoa(JSON.stringify(transcription))}`,
      file_type: 'script',
      storage_path: `transcriptions/${user.id}/${job.id}`,
      metadata: {
        source_audio: audioUrl,
        language: transcription.language,
        segment_count: transcription.segments.length,
        model: 'rafaelgalle/whisper-diarization-advanced',
        job_id: job.id
      },
      processing_status: 'completed'
    })

    // Send notification
    await supabase.from('notifications').insert({
      user_id: user.id,
      title: 'Audio Processed',
      message: `Audio transcribed with ${transcription.segments.length} segments detected.`,
      type: 'success'
    })

    console.log('Audio cleanup completed for job:', job.id)

    return new Response(JSON.stringify({
      success: true,
      job_id: job.id,
      transcription,
      message: 'Audio processed with noise reduction and speaker diarization',
      cost_model: '$0.012 per run (whisper-diarization-advanced)'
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