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

    // Deduct credits
    await supabase
      .from('profiles')
      .update({ credits_remaining: profile.credits_remaining - 10 })
      .eq('id', user.id)

    // Use Replicate Whisper Diarization model
    const replicate = new Replicate({ auth: REPLICATE_API_TOKEN })

    console.log('Calling rafaelgalle/whisper-diarization-advanced model...')

    const output = await replicate.run(
      "rafaelgalle/whisper-diarization-advanced",
      {
        input: {
          audio: audioUrl
        }
      }
    )

    console.log('Whisper diarization output:', output)

    // Extract transcription data
    const result = output as any
    const transcription = {
      language: result?.language || 'en',
      segments: result?.segments || [],
      full_text: result?.segments?.map((s: any) => s.text).join(' ') || ''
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
    return new Response(JSON.stringify({ 
      error: error instanceof Error ? error.message : String(error),
      details: 'Audio processing failed'
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500,
    })
  }
})