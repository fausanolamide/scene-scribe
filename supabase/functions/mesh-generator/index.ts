import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const CREDIT_COST = 25;

type ReplicatePredictionStatus =
  | "starting"
  | "processing"
  | "succeeded"
  | "failed"
  | "canceled";

type TrellisOutput = {
  model_file?: string | null;
  color_video?: string | null;
  gaussian_ply?: string | null;
  normal_video?: string | null;
  combined_video?: string | null;
  no_background_images?: string[] | null;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const replicateHeaders = (token: string) => ({
  "Authorization": `Token ${token}`,
  "Content-Type": "application/json",
});

async function getImageTo3DVersionId(token: string): Promise<string> {
  // Check if specific version is configured
  const configured = Deno.env.get("REPLICATE_IMAGE_TO_3D_VERSION")?.trim();
  if (configured) return configured;

  // Use stability-ai/stable-point-e which is a reliable image-to-3D model
  const modelName = "stability-ai/stable-point-e";
  const res = await fetch(`https://api.replicate.com/v1/models/${modelName}`, {
    headers: replicateHeaders(token),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Failed to fetch model version from Replicate (${res.status}): ${text || res.statusText}`,
    );
  }

  const data = await res.json();
  const versionId = data?.latest_version?.id;
  if (!versionId) {
    throw new Error(
      "Replicate model metadata did not include latest_version.id; set REPLICATE_IMAGE_TO_3D_VERSION",
    );
  }

  return String(versionId);
}

async function replicateCreatePrediction(
  token: string,
  version: string,
  input: Record<string, unknown>,
) {
  const res = await fetch("https://api.replicate.com/v1/predictions", {
    method: "POST",
    headers: replicateHeaders(token),
    body: JSON.stringify({ version, input }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Replicate prediction create failed (${res.status}): ${text || res.statusText}`,
    );
  }

  return await res.json();
}

async function replicateGetPrediction(token: string, predictionId: string) {
  const res = await fetch(
    `https://api.replicate.com/v1/predictions/${encodeURIComponent(predictionId)}`,
    { headers: replicateHeaders(token) },
  );

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Replicate prediction get failed (${res.status}): ${text || res.statusText}`,
    );
  }

  return await res.json();
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  let jobId: string | null = null;

  try {
    const REPLICATE_API_TOKEN = Deno.env.get('REPLICATE_API_TOKEN') || Deno.env.get('REPLICATE_API_KEY');
    if (!REPLICATE_API_TOKEN) {
      throw new Error('REPLICATE_API_TOKEN (or REPLICATE_API_KEY) is not configured');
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
    const {
      project_id,
      image_url,
      images,
      prompt,
      preview_only = false,
      job_id,
      prediction_id,
      // Optional TRELLIS knobs (pass-through)
      seed,
      randomize_seed,
      generate_color,
      generate_normal,
      generate_model,
      save_gaussian_ply,
      return_no_background,
      ss_guidance_strength,
      ss_sampling_steps,
      slat_guidance_strength,
      slat_sampling_steps,
      mesh_simplify,
      texture_size,
    } = body;

    const inputImages: string[] = Array.isArray(images)
      ? images.filter((v: unknown) => typeof v === "string" && v.trim().length > 0)
      : [];

    if (typeof image_url === "string" && image_url.trim().length > 0) {
      inputImages.push(image_url);
    }

    if (inputImages.length === 0 && !prediction_id) {
      return new Response(
        JSON.stringify({ error: 'images (or image_url) is required for 3D mesh generation' }),
        { status: 400, headers: corsHeaders }
      );
    }

    // Get user profile for credits check
    const { data: profile } = await supabase
      .from('profiles')
      .select('credits_remaining, credits_used')
      .eq('id', user.id)
      .single();

    // Only check credits for non-preview (save to library) requests on START.
    // Polling should not be blocked by credit checks; we re-check at save time.
    const isPollRequest = typeof (body?.prediction_id) === "string" && body.prediction_id.trim().length > 0;
    if (!preview_only && !isPollRequest) {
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

    const isPoll = typeof prediction_id === "string" && prediction_id.trim().length > 0;
    const resolvedJobId = typeof job_id === "string" && job_id.trim().length > 0 ? job_id : null;

    // For polling: we need a job id to update. For starting: we'll create one.
    let job = null as any;

    if (isPoll) {
      if (!resolvedJobId) {
        return new Response(
          JSON.stringify({ error: 'job_id is required when polling prediction_id' }),
          { status: 400, headers: corsHeaders }
        );
      }

      const { data: existingJob, error: jobFetchError } = await supabase
        .from('jobs')
        .select('*')
        .eq('id', resolvedJobId)
        .eq('user_id', user.id)
        .single();

      if (jobFetchError || !existingJob) {
        return new Response(
          JSON.stringify({ error: 'Job not found' }),
          { status: 404, headers: corsHeaders }
        );
      }

      job = existingJob;
      jobId = job.id;
    } else {
      console.log(`Starting TRELLIS 3D generation (preview_only: ${preview_only}) for user:`, user.id);

      const { data: createdJob, error: jobError } = await supabase
        .from('jobs')
        .insert({
          user_id: user.id,
          project_id: project_id || null,
          type: 'mesh',
          status: 'processing',
          input_data: { images: inputImages, prompt, preview_only, model: 'stability-ai/stable-point-e' }
        })
        .select()
        .single();

      if (jobError) throw jobError;
      job = createdJob;
      jobId = job.id;
    }

    const trellisVersion = await getImageTo3DVersionId(REPLICATE_API_TOKEN);

    let prediction: any;
    if (isPoll) {
      prediction = await replicateGetPrediction(REPLICATE_API_TOKEN, prediction_id);
    } else {
      // Stable Point-E expects `image` as a single URI
      const modelInput: Record<string, unknown> = {
        image: inputImages[0], // Point-E takes single image
        prompt: prompt || "a 3D model",
      };

      // Remove undefined values
      Object.keys(modelInput).forEach((k) => {
        if (modelInput[k] === undefined) delete modelInput[k];
      });

      prediction = await replicateCreatePrediction(REPLICATE_API_TOKEN, trellisVersion, modelInput);

      await supabase
        .from('jobs')
        .update({
          input_data: {
            ...(job.input_data || {}),
            replicate_prediction_id: prediction.id,
            replicate_version: trellisVersion,
          },
        })
        .eq('id', job.id);
    }

    const predictionStatus = String(prediction.status || "processing") as ReplicatePredictionStatus;

    // If still running, return quickly; frontend can poll.
    if (predictionStatus === "starting" || predictionStatus === "processing") {
      return new Response(
        JSON.stringify({
          success: true,
          job_id: job.id,
          prediction_id: prediction.id,
          status: predictionStatus,
          preview_only,
          saved_to_library: false,
          credits_used: 0,
          message: "Generation in progress",
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 },
      );
    }

    if (predictionStatus !== "succeeded") {
      const err = prediction?.error ? String(prediction.error) : "Unknown error";
      throw new Error(`Image-to-3D prediction ${predictionStatus}: ${err}`);
    }

    // Point-E returns output as a URL string directly
    const output = prediction.output;
    const modelFileUrl = typeof output === 'string' ? output : (output?.model_file || output?.glb || null);

    await supabase
      .from('jobs')
      .update({
        status: 'done',
        output_data: {
          model_url: modelFileUrl,
          format: 'glb',
          outputs: output,
          source_images: inputImages,
          preview_only,
          replicate_prediction_id: prediction.id,
          model: 'stability-ai/stable-point-e',
        },
        completed_at: new Date().toISOString(),
      })
      .eq('id', job.id);

    let savedToLibrary = false;
    let creditsUsed = 0;

    if (!preview_only) {
      // Idempotency: only save/deduct once per job.
      const { data: existingAsset } = await supabase
        .from('user_assets')
        .select('id')
        .eq('user_id', user.id)
        .eq('file_type', 'mesh')
        .contains('metadata', { job_id: job.id })
        .maybeSingle();

      if (!existingAsset) {
        if (!modelFileUrl) {
          throw new Error('TRELLIS succeeded but did not return model_file');
        }

        const { data: freshProfile } = await supabase
          .from('profiles')
          .select('credits_remaining, credits_used')
          .eq('id', user.id)
          .single();

        if (!freshProfile || freshProfile.credits_remaining < CREDIT_COST) {
          return new Response(
            JSON.stringify({
              success: true,
              job_id: job.id,
              prediction_id: prediction.id,
              status: predictionStatus,
              model_url: modelFileUrl,
              outputs: output,
              preview_only,
              saved_to_library: false,
              credits_used: 0,
              error: 'Insufficient credits',
              message: `Generation completed, but you need ${CREDIT_COST} credits to save to library.`,
              credits_required: CREDIT_COST,
              credits_available: freshProfile?.credits_remaining || 0,
            }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 402 },
          );
        }

        await supabase
          .from('profiles')
          .update({
            credits_remaining: freshProfile.credits_remaining - CREDIT_COST,
            credits_used: (freshProfile.credits_used || 0) + CREDIT_COST,
          })
          .eq('id', user.id);

        await supabase.from('user_assets').insert({
          user_id: user.id,
          project_id: project_id || null,
          filename: `mesh_${Date.now()}.glb`,
          file_url: modelFileUrl,
          file_type: 'mesh',
          storage_path: `meshes/${user.id}/${job.id}`,
          metadata: {
            source_images: inputImages,
            prompt: prompt || null,
            model: 'stability-ai/stable-point-e',
            job_id: job.id,
            prediction_id: prediction.id,
            outputs: output,
          },
          processing_status: 'completed',
        });

        await supabase.from('notifications').insert({
          user_id: user.id,
          title: '3D Mesh Saved',
          message: 'Your 3D mesh has been saved to your library and is ready for download.',
          type: 'success',
        });
      }

      savedToLibrary = true;
      creditsUsed = CREDIT_COST;
    }

    return new Response(
      JSON.stringify({
        success: true,
        job_id: job.id,
        prediction_id: prediction.id,
        status: predictionStatus,
        model_url: modelFileUrl,
        outputs: output,
        preview_only,
        saved_to_library: savedToLibrary,
        credits_used: creditsUsed,
        message: preview_only
          ? '3D mesh preview generated (free). Save to library to download.'
          : '3D mesh saved to library successfully!',
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 },
    );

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