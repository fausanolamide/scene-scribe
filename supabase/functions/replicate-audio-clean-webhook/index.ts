// @ts-nocheck
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function verifyWebhookSignature(args: {
  req: Request;
  rawBody: Uint8Array;
  secret: string;
}): Promise<boolean> {
  // Replicate supports webhook signing via a shared secret.
  // Header name may vary in casing.
  const signatureHeader =
    args.req.headers.get("x-replicate-signature") ||
    args.req.headers.get("X-Replicate-Signature") ||
    "";

  if (!signatureHeader) {
    return false;
  }

  // Expected formats vary; handle "sha256=..." or raw hex.
  const provided = signatureHeader.includes("=")
    ? signatureHeader.split("=").slice(1).join("=")
    : signatureHeader;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(args.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const mac = await crypto.subtle.sign("HMAC", key, args.rawBody.slice().buffer);
  const expectedHex = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  // Constant-time compare
  if (provided.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < provided.length; i++) {
    diff |= provided.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return diff === 0;
}

function extractOutputUrl(output: unknown): string | null {
  if (!output) return null;
  if (typeof output === "string") return output;
  if (Array.isArray(output)) {
    const first = output.find((x) => typeof x === "string") as string | undefined;
    return first || null;
  }
  if (typeof output === "object") {
    const o = output as Record<string, unknown>;
    const v = o.output || o.audio || o.url;
    return typeof v === "string" ? v : null;
  }
  return null;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const url = new URL(req.url);
  const jobId = url.searchParams.get("job_id") || url.searchParams.get("jobId");
  if (!jobId) {
    return new Response(JSON.stringify({ error: "Missing job_id" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Read raw body once (needed for signature verification + JSON parsing)
  const rawBody = new Uint8Array(await req.arrayBuffer());
  const webhookSecret = Deno.env.get("REPLICATE_WEBHOOK_SECRET");
  
  // Only verify signature if webhook secret is configured AND signature header exists
  if (webhookSecret) {
    const signatureHeader = req.headers.get("x-replicate-signature") || 
                           req.headers.get("X-Replicate-Signature");
    
    if (signatureHeader) {
      const ok = await verifyWebhookSignature({ req, rawBody, secret: webhookSecret });
      if (!ok) {
        console.warn('Webhook signature verification failed');
        return new Response(JSON.stringify({ error: "Invalid webhook signature" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      console.log('Webhook signature verified successfully');
    } else {
      console.log('No signature header present, skipping verification');
    }
  } else {
    console.log('No webhook secret configured, skipping signature verification');
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  );

  try {
    const payloadText = new TextDecoder().decode(rawBody);
    const payload = JSON.parse(payloadText) as {
      id?: string;
      status?: string;
      output?: unknown;
      error?: string;
    };

    const status = payload.status;
    const predictionId = payload.id || null;

    if (status === "succeeded") {
      const modelOutputUrl = extractOutputUrl(payload.output);
      if (!modelOutputUrl) {
        await supabase
          .from("jobs")
          .update({
            status: "failed",
            error_message: "Replicate succeeded but returned no output URL",
            completed_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", jobId);

        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Mark job as finishing while we persist output.
      await supabase
        .from("jobs")
        .update({
          status: "finishing",
          output_data: {
            original_output_url: modelOutputUrl,
            prediction_id: predictionId,
            model: "playmore/speech-enhancer",
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", jobId);

      let finalUrl = modelOutputUrl;
      let storagePath: string | null = null;

      // Best-effort: copy output into Supabase Storage for durability/CORS.
      try {
        const resp = await fetch(modelOutputUrl);
        if (resp.ok) {
          const contentType = resp.headers.get("content-type") || "audio/wav";
          const blob = await resp.blob();
          const ext = contentType.includes("mpeg")
            ? "mp3"
            : contentType.includes("ogg")
              ? "ogg"
              : contentType.includes("webm")
                ? "webm"
                : "wav";

          const fileName = `audio-clean-${jobId}-${Date.now()}.${ext}`;
          const { error: uploadError } = await supabase.storage
            .from("outputs")
            .upload(fileName, blob, {
              contentType,
              upsert: false,
            });

          if (!uploadError) {
            const { data: publicUrlData } = supabase.storage
              .from("outputs")
              .getPublicUrl(fileName);
            finalUrl = publicUrlData.publicUrl;
            storagePath = fileName;
          }
        }
      } catch {
        // Ignore copy errors; fall back to Replicate URL.
      }

      await supabase
        .from("jobs")
        .update({
          status: "done",
          output_data: {
            output_url: finalUrl,
            original_output_url: modelOutputUrl,
            prediction_id: predictionId,
            model: "playmore/speech-enhancer",
            storage_path: storagePath,
          },
          completed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", jobId);

      const { data: jobRow } = await supabase
        .from("jobs")
        .select("user_id, project_id, input_data")
        .eq("id", jobId)
        .single();

      if (jobRow?.user_id) {
        await supabase.from("user_assets").insert({
          user_id: jobRow.user_id,
          project_id: jobRow.project_id || null,
          filename: `cleaned_audio_${Date.now()}.wav`,
          file_url: finalUrl,
          file_type: "audio",
          storage_path: storagePath || `cleaned-audio/${jobRow.user_id}/${jobId}`,
          metadata: {
            source_audio: jobRow.input_data?.file_url,
            model: "playmore/speech-enhancer",
            prediction_id: predictionId,
            job_id: jobId,
          },
          processing_status: "completed",
        });

        await supabase.from("notifications").insert({
          user_id: jobRow.user_id,
          title: "Audio Cleaned",
          message: "Your audio has been successfully denoised and enhanced.",
          type: "success",
        });
      }

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (status === "failed" || status === "canceled") {
      await supabase
        .from("jobs")
        .update({
          status: "failed",
          error_message: payload.error || `Replicate status: ${status}`,
          completed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", jobId);

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Ignore non-terminal events.
    return new Response(JSON.stringify({ ok: true, ignored: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("replicate-audio-clean-webhook error:", error);
    await supabase
      .from("jobs")
      .update({
        status: "failed",
        error_message: error instanceof Error ? error.message : String(error),
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId);

    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
