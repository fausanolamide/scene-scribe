import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type PredictionStatus = "starting" | "processing" | "succeeded" | "failed" | "canceled";

const replicateHeaders = (token: string) => ({
  "Authorization": `Token ${token}`,
  "Content-Type": "application/json",
  "Prefer": "wait",
});

/**
 * Text-to-Image Edge Function using ByteDance Seedream 4.0
 * 
 * Seedream 4.0 features:
 * - Unified text-to-image generation and editing
 * - High-resolution outputs up to 4K
 * - Multi-reference and batch workflows
 * - Natural-language prompt editing
 */

async function replicateCreatePrediction(
  token: string,
  input: Record<string, unknown>,
) {
  // Use the official model endpoint for bytedance/seedream-4
  const res = await fetch("https://api.replicate.com/v1/models/bytedance/seedream-4/predictions", {
    method: "POST",
    headers: replicateHeaders(token),
    body: JSON.stringify({ input }),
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
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: { user }, error: userError } = await supabase.auth.getUser(
      authHeader.replace("Bearer ", ""),
    );

    if (userError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const {
      prediction_id,
      prompt,
      image_input,
      size,
      aspect_ratio,
      width,
      height,
      sequential_image_generation,
      max_images,
      enhance_prompt,
    } = body || {};

    // Poll for existing prediction
    if (prediction_id) {
      const prediction = await replicateGetPrediction(replicateToken, prediction_id);
      const predictionStatus = String(prediction?.status || "processing") as PredictionStatus;
      const output = prediction?.output;
      const imageUrls = Array.isArray(output) ? output : [];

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
    }

    // Create new prediction
    if (typeof prompt !== "string" || prompt.trim().length === 0) {
      return new Response(JSON.stringify({ error: "prompt is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Build Seedream 4.0 input
    const input: Record<string, unknown> = {
      prompt: prompt.trim(),
    };

    // Image input for image-to-image generation
    if (Array.isArray(image_input) && image_input.length > 0) {
      input.image_input = image_input.slice(0, 10); // Max 10 images
    }

    // Resolution: 1K, 2K, 4K, or custom
    if (size && typeof size === "string") {
      input.size = size;
    } else {
      input.size = "1K"; // Default to 1K for faster generation
    }

    // Aspect ratio (only used when size is not 'custom')
    if (aspect_ratio && typeof aspect_ratio === "string") {
      input.aspect_ratio = aspect_ratio;
    } else {
      input.aspect_ratio = "1:1"; // Default square
    }

    // Custom dimensions (only used when size='custom')
    if (size === "custom") {
      const parsedWidth = Number(width);
      const parsedHeight = Number(height);
      if (Number.isFinite(parsedWidth) && parsedWidth >= 1024 && parsedWidth <= 4096) {
        input.width = parsedWidth;
      }
      if (Number.isFinite(parsedHeight) && parsedHeight >= 1024 && parsedHeight <= 4096) {
        input.height = parsedHeight;
      }
    }

    // Sequential image generation mode
    if (sequential_image_generation && typeof sequential_image_generation === "string") {
      input.sequential_image_generation = sequential_image_generation;
    } else {
      input.sequential_image_generation = "disabled"; // Generate single image by default
    }

    // Max images when sequential_image_generation='auto'
    if (sequential_image_generation === "auto") {
      const maxImagesValue = Number(max_images);
      if (Number.isFinite(maxImagesValue) && maxImagesValue >= 1 && maxImagesValue <= 15) {
        input.max_images = maxImagesValue;
      } else {
        input.max_images = 1;
      }
    }

    // Prompt enhancement
    if (typeof enhance_prompt === "boolean") {
      input.enhance_prompt = enhance_prompt;
    }

    console.log("Creating Seedream 4.0 prediction with input:", JSON.stringify(input));

    const prediction = await replicateCreatePrediction(replicateToken, input);

    const predictionStatus = String(prediction?.status || "processing") as PredictionStatus;
    const output = prediction?.output;
    const imageUrls = Array.isArray(output) ? output : [];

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
