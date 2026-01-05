import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import Replicate from "https://esm.sh/replicate@0.25.2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const CREDIT_COST = 25;

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  let jobId: string | null = null;

  try {
    const REPLICATE_API_TOKEN = Deno.env.get('REPLICATE_API_TOKEN');
    if (!REPLICATE_API_TOKEN) {
      throw new Error('REPLICATE_API_TOKEN is not configured');
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'No authorization header' }),
        { status: 401, headers: corsHeaders }
      );
    }

    const { data: { user }, error: userError } = await supabase.auth.getUser(
      authHeader.replace('Bearer ', '')
    );

    if (userError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: corsHeaders }
      );
    }

    const body = await req.json();
    const { project_id, image_url, prompt, preview_only = false } = body;

    if (!image_url) {
      return new Response(
        JSON.stringify({ error: 'image_url is required for 3D mesh generation' }),
        { status: 400, headers: corsHeaders }
      );
    }

    // Get user profile for credits check
    const { data: profile } = await supabase
      .from('profiles')
      .select('credits_remaining, credits_used')
      .eq('id', user.id)
      .single();

    // Only check credits for non-preview (save to library) requests
    if (!preview_only) {
      if (!profile || profile.credits_remaining < CREDIT_COST) {
        return new Response(
          JSON.stringify({ 
            error: 'Insufficient credits',
            message: `Need ${CREDIT_COST} credits to save 3D mesh to library.`,
            credits_required: CREDIT_COST,
            credits_available: profile?.credits_remaining || 0
          }),
          { status: 402, headers: corsHeaders }
        );
      }
    }

    console.log(`Starting 3D mesh generation (preview_only: ${preview_only}) for:`, { image_url, user_id: user.id });

    // Create job record
    const { data: job, error: jobError } = await supabase
      .from('jobs')
      .insert({
        user_id: user.id,
        project_id: project_id || null,
        type: 'mesh',
        status: 'processing',
        input_data: { image_url, prompt, preview_only }
      })
      .select()
      .single();

    if (jobError) {
      throw jobError;
    }

    jobId = job.id;

    // Use Replicate for 3D mesh generation
    const replicate = new Replicate({ auth: REPLICATE_API_TOKEN });

    console.log('Calling TripoSR image-to-3D model...');

    // Use predictions API with version hash for reliability
    // TripoSR by camenduru - fast image to 3D
    const prediction = await replicate.predictions.create({
      version: "c7e4f5b91b5a09a3b287e3d64f30785a2c142c7f6e5b0e0e9a5d8e1f70de9e6b",
      input: {
        image: image_url,
        do_remove_background: true,
        foreground_ratio: 0.85,
        render: true
      }
    });

    console.log('Prediction created:', prediction.id);

    // Wait for completion (poll for status)
    let result = prediction;
    while (result.status !== 'succeeded' && result.status !== 'failed') {
      await new Promise(resolve => setTimeout(resolve, 2000));
      result = await replicate.predictions.get(prediction.id);
      console.log('Prediction status:', result.status);
    }

    if (result.status === 'failed') {
      throw new Error(`Model prediction failed: ${result.error || 'Unknown error'}`);
    }

    console.log('TripoSR model output:', JSON.stringify(result.output).substring(0, 500));

    // Extract the model file URL from output
    let modelFileUrl: string;
    const output = result.output;
    if (typeof output === 'string') {
      modelFileUrl = output;
    } else if (Array.isArray(output) && output.length > 0) {
      // TripoSR usually returns array with mesh URL
      modelFileUrl = output[0];
    } else if ((output as any)?.mesh) {
      modelFileUrl = (output as any).mesh;
    } else if ((output as any)?.model_file) {
      modelFileUrl = (output as any).model_file;
    } else {
      // Fallback
      modelFileUrl = JSON.stringify(output);
    }

    // Update job with results
    await supabase.from('jobs').update({
      status: 'done',
      output_data: { 
        model_url: modelFileUrl,
        format: 'glb',
        source_image: image_url,
        preview_only
      },
      completed_at: new Date().toISOString()
    }).eq('id', job.id);

    // If NOT preview_only, deduct credits and store to library
    if (!preview_only && profile) {
      // Deduct credits
      await supabase
        .from('profiles')
        .update({ 
          credits_remaining: profile.credits_remaining - CREDIT_COST,
          credits_used: (profile.credits_used || 0) + CREDIT_COST
        })
        .eq('id', user.id);

      // Store as user asset
      await supabase.from('user_assets').insert({
        user_id: user.id,
        project_id: project_id || null,
        filename: `mesh_${Date.now()}.glb`,
        file_url: modelFileUrl,
        file_type: 'mesh',
        storage_path: `meshes/${user.id}/${job.id}`,
        metadata: {
          source_image: image_url,
          prompt: prompt || null,
          model: 'tencent/hunyuan3d-2',
          job_id: job.id
        },
        processing_status: 'completed'
      });

      // Send notification
      await supabase.from('notifications').insert({
        user_id: user.id,
        title: '3D Mesh Saved',
        message: 'Your 3D mesh has been saved to your library and is ready for download.',
        type: 'success'
      });

      console.log('Mesh saved to library for job:', job.id);
    } else {
      console.log('Preview generated (not saved to library) for job:', job.id);
    }

    return new Response(JSON.stringify({
      success: true,
      job_id: job.id,
      model_url: modelFileUrl,
      preview_only,
      saved_to_library: !preview_only,
      credits_used: preview_only ? 0 : CREDIT_COST,
      message: preview_only 
        ? '3D mesh preview generated (free). Save to library to download.'
        : '3D mesh saved to library successfully!'
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    });

  } catch (error) {
    console.error('Error in mesh-generator function:', error);
    
    // Try to update the job as failed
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
      details: 'Mesh generation failed'
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500,
    });
  }
});