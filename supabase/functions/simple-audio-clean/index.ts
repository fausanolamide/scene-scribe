import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0"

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
    const replicateToken = Deno.env.get('REPLICATE_API_TOKEN') || Deno.env.get('REPLICATE_API_KEY')
    if (!replicateToken) {
      throw new Error('REPLICATE_API_TOKEN (or REPLICATE_API_KEY) is not configured')
    }
    const replicateWebhookSecret = Deno.env.get('REPLICATE_WEBHOOK_SECRET')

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
    const { audioUrl, file_path, projectId, model } = body
    const resolvedAudioUrl = audioUrl || file_path
    // Valid models for playmore/speech-enhancer
    const validModels = ['mossformer2_se_48k', 'resemble_denoiser']
    const selectedModel = validModels.includes(model) ? model : 'mossformer2_se_48k'

    console.log('Step 1: Received request with audioUrl:', resolvedAudioUrl ? resolvedAudioUrl.substring(0, 50) + '...' : 'MISSING')

    if (!resolvedAudioUrl) {
      return new Response(
        JSON.stringify({ error: 'Audio URL is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check user credits (10 credits per audio cleanup)
    console.log('Step 2: Checking user credits for user:', user.id)
    let { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('credits_remaining')
      .eq('id', user.id)
      .maybeSingle()

    // If profile doesn't exist, create one with default credits
    if (!profile) {
      console.log('Profile not found, creating with default credits...')
      const { data: newProfile, error: createError } = await supabase
        .from('profiles')
        .insert({
          id: user.id,
          email: user.email || 'unknown@example.com',
          credits_remaining: 100,
          credits_used: 0
        })
        .select('credits_remaining')
        .maybeSingle()

      if (createError) {
        console.error('Profile creation error:', createError)
        return new Response(
          JSON.stringify({ error: `Failed to create profile: ${createError.message}` }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
      profile = newProfile
    } else if (profileError) {
      console.error('Profile fetch error:', profileError)
      return new Response(
        JSON.stringify({ error: `Failed to fetch profile: ${profileError.message}` }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    console.log('Step 2b: Profile credits:', profile?.credits_remaining)

    if (!profile || (profile.credits_remaining !== null && profile.credits_remaining < 10)) {
      return new Response(
        JSON.stringify({ error: 'Insufficient credits. Need 10 credits for audio cleanup.' }),
        { status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    console.log('Step 3: Creating job record...')

    // Create job record (async processing)
    const { data: job, error: jobError } = await supabase
      .from('jobs')
      .insert({
        user_id: user.id,
        project_id: projectId || null,
        type: 'audio-clean',
        status: 'queued',
        input_data: { file_url: resolvedAudioUrl, model: selectedModel }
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

    // Start Replicate async prediction (webhook-based to avoid edge timeouts)
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const webhookUrl = `${supabaseUrl}/functions/v1/replicate-audio-clean-webhook?job_id=${job.id}`

    console.log('Step 5: Creating Replicate prediction (async)...')
    console.log('Audio URL being processed:', resolvedAudioUrl)

    const predictionResp = await fetch('https://api.replicate.com/v1/predictions', {
      method: 'POST',
      headers: {
        'Authorization': `Token ${replicateToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        version: "de680605b626691a987a46d3c6b672cb411b9e9cca026cfcb946607165391087",
        input: {
          audio: resolvedAudioUrl,
          model: selectedModel
        },
        webhook: webhookUrl,
        webhook_events_filter: ["completed"]
      })
    })

    const predictionData = await predictionResp.json().catch(() => null)
    if (!predictionResp.ok) {
      const details = predictionData ? JSON.stringify(predictionData) : await predictionResp.text().catch(() => '')
      await supabase.from('jobs').update({
        status: 'failed',
        error_message: `Failed to start Replicate prediction: ${details || predictionResp.statusText}`,
        completed_at: new Date().toISOString()
      }).eq('id', job.id)
      throw new Error(`Failed to start audio cleanup: ${details || predictionResp.statusText}`)
    }

    const predictionId = predictionData?.id as string | undefined
    await supabase.from('jobs').update({
      status: 'running',
      input_data: {
        file_url: resolvedAudioUrl,
        model: selectedModel,
        replicate_prediction_id: predictionId || null,
        replicate_model: 'playmore/speech-enhancer'
      },
      updated_at: new Date().toISOString()
    }).eq('id', job.id)

    console.log('Replicate prediction created:', predictionId)

    return new Response(JSON.stringify({
      success: true,
      job_id: job.id,
      prediction_id: predictionId,
      message: 'Audio cleanup started. Results will appear when processing completes.'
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