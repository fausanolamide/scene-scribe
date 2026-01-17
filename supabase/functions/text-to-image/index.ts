import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type PredictionStatus = "starting" | "processing" | "succeeded" | "failed" | "canceled";

const replicateHeaders = (token: string) => ({
  "Authorization": `Token ${token}`,
  "Content-Type": "application/json",
});

async function getFluxProVersion(token: string): Promise<string> {
  const configured = Deno.env.get("REPLICATE_FLUX_PRO_1_1_VERSION")?.trim();
  if (configured) return configured;

  const res = await fetch("https://api.replicate.com/v1/models/black-forest-labs/flux-1.1-pro", {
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
      "Replicate model metadata did not include latest_version.id; set REPLICATE_FLUX_PRO_1_1_VERSION",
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
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const replicateToken = Deno.env.get("REPLICATE_API_TOKEN") || Deno.env.get("REPLICATE_API_KEY");
    if (!replicateToken) {
      throw new Error("REPLICATE_API_TOKEN (or REPLICATE_API_KEY) is not configured");
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "No authorization header" }), {
        status: 401,
        headers: corsHeaders,
      });
    }

    const { data: { user }, error: userError } = await supabase.auth.getUser(
      authHeader.replace("Bearer ", ""),
    );

    if (userError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: corsHeaders,
      });
    }

    const body = await req.json();
    const {
      prediction_id,
      prompt,
      negative_prompt,
      width,
      height,
      num_outputs,
      guidance,
      safety_tolerance,
      output_format,
      output_quality,
      seed,
    } = body || {};

    if (!prediction_id && (typeof prompt !== "string" || prompt.trim().length === 0)) {
      return new Response(JSON.stringify({ error: "prompt is required" }), {
        status: 400,
        headers: corsHeaders,
      });
    }

    const fluxVersion = await getFluxProVersion(replicateToken);

    let prediction: any;
    if (prediction_id) {
      prediction = await replicateGetPrediction(replicateToken, prediction_id);
    } else {
      const input: Record<string, unknown> = {
        prompt: prompt.trim(),
      };

      if (typeof negative_prompt === "string" && negative_prompt.trim()) {
        input.negative_prompt = negative_prompt.trim();
      }

      const parsedWidth = Number(width);
      const parsedHeight = Number(height);
      if (Number.isFinite(parsedWidth)) input.width = parsedWidth;
      if (Number.isFinite(parsedHeight)) input.height = parsedHeight;

      const outputs = Number(num_outputs);
      if (Number.isFinite(outputs)) {
        input.num_outputs = Math.min(Math.max(Math.floor(outputs), 1), 4);
      }

      const guidanceValue = Number(guidance);
      if (Number.isFinite(guidanceValue)) input.guidance = guidanceValue;

      const safetyValue = Number(safety_tolerance);
      if (Number.isFinite(safetyValue)) input.safety_tolerance = safetyValue;

      if (typeof output_format === "string" && output_format.trim()) {
        input.output_format = output_format;
      }

      const qualityValue = Number(output_quality);
      if (Number.isFinite(qualityValue)) input.output_quality = qualityValue;

      const seedValue = Number(seed);
      if (Number.isFinite(seedValue)) input.seed = seedValue;

      prediction = await replicateCreatePrediction(replicateToken, fluxVersion, input);
    }

    const predictionStatus = String(prediction?.status || "processing") as PredictionStatus;
    const output = prediction?.output;
    const imageUrls = Array.isArray(output)
      ? output
      : typeof output === "string"
        ? [output]
        : [];

    if (predictionStatus === "starting" || predictionStatus === "processing") {
      return new Response(
        JSON.stringify({
          success: true,
          status: predictionStatus,
          prediction_id: prediction.id,
          message: "Generation in progress",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 },
      );
    }

    if (predictionStatus !== "succeeded") {
      const err = prediction?.error ? String(prediction.error) : `Prediction ${predictionStatus}`;
      return new Response(
        JSON.stringify({ error: err, status: predictionStatus }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500 },
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        status: predictionStatus,
        prediction_id: prediction.id,
        outputs: output,
        image_urls: imageUrls,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 },
    );
  } catch (error) {
    console.error("Error in text-to-image function:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500 },
    );
  }
});

