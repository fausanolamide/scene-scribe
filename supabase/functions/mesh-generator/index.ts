import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import Replicate from "https://esm.sh/replicate@0.25.2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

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
    const { project_id, image_url, prompt } = body;

    if (!image_url) {
      return new Response(
        JSON.stringify({ error: 'image_url is required for 3D mesh generation' }),
        { status: 400, headers: corsHeaders }
      );
    }

    // Check user credits (25 credits per mesh)
    const { data: profile } = await supabase
      .from('profiles')
      .select('credits_remaining')
      .eq('id', user.id)
      .single();

    if (!profile || profile.credits_remaining < 25) {
      return new Response(
        JSON.stringify({ error: 'Insufficient credits. Need 25 credits for 3D mesh generation.' }),
        { status: 402, headers: corsHeaders }
      );
    }

    console.log('Starting Trellis 3D mesh generation for:', { image_url, user_id: user.id });

    // Create job record with processing status
    const { data: job, error: jobError } = await supabase
      .from('jobs')
      .insert({
        user_id: user.id,
        project_id: project_id || null,
        type: 'mesh',
        status: 'processing',
        input_data: { image_url, prompt }
      })
      .select()
      .single();

    if (jobError) {
      throw jobError;
    }

    // Store job ID for error handling
    jobId = job.id;

    // Deduct credits after job creation
    await supabase
      .from('profiles')
      .update({ credits_remaining: profile.credits_remaining - 25 })
      .eq('id', user.id);

    // Use Replicate Trellis model for 3D mesh generation
    const replicate = new Replicate({ auth: REPLICATE_API_TOKEN });

    console.log('Calling firtoz/trellis model...');

    const output = await replicate.run(
      "firtoz/trellis",
      {
        input: {
          images: [image_url]
        }
      }
    );

    console.log('Trellis model output:', output);

    // Extract the model file URL from output
    const modelFileUrl = typeof output === 'string' ? output : 
                         (output as any)?.model_file || 
                         (output as any)?.[0] || 
                         JSON.stringify(output);

    // Update job with results
    await supabase.from('jobs').update({
      status: 'done',
      output_data: { 
        model_url: modelFileUrl,
        format: 'glb',
        source_image: image_url
      },
      completed_at: new Date().toISOString()
    }).eq('id', job.id);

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
        model: 'firtoz/trellis',
        job_id: job.id
      },
      processing_status: 'completed'
    });

    // Send notification
    await supabase.from('notifications').insert({
      user_id: user.id,
      title: '3D Mesh Generated',
      message: 'Your 3D mesh has been generated and is ready for download.',
      type: 'success'
    });

    console.log('Mesh generation completed for job:', job.id);

    return new Response(JSON.stringify({
      success: true,
      job_id: job.id,
      model_url: modelFileUrl,
      message: '3D mesh generated successfully',
      cost_model: '$0.038 per generation (firtoz/trellis)'
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    });

  } catch (error) {
    console.error('Error in mesh-generator function:', error);
    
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
      details: 'Mesh generation failed'
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500,
    });
  }
});