import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const TRIPO3D_API_KEY = Deno.env.get('TRIPO3D_API_KEY');
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const CREDIT_COST = 20;

interface TaskResponse {
  code: number;
  data: {
    task_id: string;
    status?: string;
    progress?: number;
    output?: {
      model?: string;
      rendered_image?: string;
      pbr_model?: string;
    };
  };
  message?: string;
}

serve(async (req) => {
  // Handle CORS
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Get user from auth header
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!TRIPO3D_API_KEY) {
      return new Response(JSON.stringify({ error: 'Tripo3D API key not configured' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const { action, image_url, task_id } = body;

    // Poll for task status
    if (action === 'poll' && task_id) {
      console.log('Polling task:', task_id);
      const pollResponse = await fetch(`https://api.tripo3d.ai/v2/openapi/task/${task_id}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${TRIPO3D_API_KEY}`,
        },
      });

      const pollData = await pollResponse.json();
      console.log('Poll response:', JSON.stringify(pollData));
      
      if (pollData.code !== 0) {
        return new Response(JSON.stringify({
          success: false,
          error: pollData.message || 'Failed to poll task',
        }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      // Include any failure info in the output
      const taskOutput = pollData.data.output || {};
      if (pollData.data.status === 'failed') {
        // Include all error details from Tripo3D
        taskOutput.error = pollData.data.failure_reason || pollData.message || 'Generation failed on the server';
        taskOutput.error_code = pollData.data.error_code;
        console.error('Tripo3D task failed:', {
          task_id: pollData.data.task_id,
          error_code: pollData.data.error_code,
          failure_reason: pollData.data.failure_reason,
          message: pollData.message,
          input: pollData.data.input,
        });
      }

      return new Response(JSON.stringify({
        success: true,
        task_id: pollData.data.task_id,
        status: pollData.data.status,
        progress: pollData.data.progress || 0,
        output: taskOutput,
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Create new generation task
    if (action === 'generate') {
      if (!image_url) {
        return new Response(JSON.stringify({ error: 'image_url is required' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      // Validate image URL is accessible before proceeding
      console.log('Validating image URL accessibility:', image_url.substring(0, 100) + '...');
      try {
        const imageCheck = await fetch(image_url, { method: 'HEAD' });
        if (!imageCheck.ok) {
          console.error('Image URL validation failed:', imageCheck.status, imageCheck.statusText);
          return new Response(JSON.stringify({ 
            error: `Image URL is not accessible (HTTP ${imageCheck.status}). Please re-upload the image.`,
            error_code: 'IMAGE_URL_INVALID'
          }), {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
        const contentType = imageCheck.headers.get('content-type') || '';
        if (!contentType.startsWith('image/')) {
          console.error('Invalid content type:', contentType);
          return new Response(JSON.stringify({ 
            error: `Invalid file type: ${contentType}. Please upload a valid image (PNG, JPG, WebP).`,
            error_code: 'INVALID_CONTENT_TYPE'
          }), {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
        console.log('Image URL validated successfully. Content-Type:', contentType);
      } catch (urlError) {
        console.error('Failed to validate image URL:', urlError);
        return new Response(JSON.stringify({ 
          error: 'Failed to validate image URL. Please check the URL is correct and try again.',
          error_code: 'URL_VALIDATION_FAILED'
        }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      // Check user credits
      let { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('credits_remaining')
        .eq('id', user.id)
        .maybeSingle();

      // If profile doesn't exist, create one with default credits
      if (!profile) {
        const { data: newProfile, error: createError } = await supabase
          .from('profiles')
          .insert({
            id: user.id,
            email: user.email || 'unknown@example.com',
            credits_remaining: 100,
            credits_used: 0
          })
          .select('credits_remaining')
          .maybeSingle();

        if (createError) {
          throw new Error(`Failed to create profile: ${createError.message}`);
        }
        profile = newProfile;
      } else if (profileError) {
        throw new Error(`Failed to fetch profile: ${profileError.message}`);
      }

      if (!profile || (profile.credits_remaining !== null && profile.credits_remaining < CREDIT_COST)) {
        return new Response(JSON.stringify({ 
          error: `Insufficient credits. You need ${CREDIT_COST} credits, but have ${profile?.credits_remaining || 0}.` 
        }), {
          status: 402,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      // Create job record
      const { data: job, error: jobError } = await supabase
        .from('jobs')
        .insert({
          user_id: user.id,
          type: '3d-generation',
          status: 'queued',
          input_data: { image_url }
        })
        .select()
        .single();

      if (jobError) {
        throw new Error(`Failed to create job: ${jobError.message}`);
      }

      // Deduct credits
      await supabase
        .from('profiles')
        .update({ credits_remaining: profile.credits_remaining - CREDIT_COST })
        .eq('id', user.id);

      // Create Tripo3D task
      console.log('Creating Tripo3D task with image URL:', image_url);
      const tripoResponse = await fetch('https://api.tripo3d.ai/v2/openapi/task', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${TRIPO3D_API_KEY}`,
        },
        body: JSON.stringify({
          type: 'image_to_model',
          model_version: 'v3.0-20250812',
          file: {
            type: 'url',
            url: image_url,
          },
        }),
      });

      const tripoData: TaskResponse = await tripoResponse.json();
      console.log('Tripo3D response:', JSON.stringify(tripoData));

      if (tripoData.code !== 0) {
        // Refund credits on failure
        await supabase
          .from('profiles')
          .update({ credits_remaining: profile.credits_remaining })
          .eq('id', user.id);
        
        // Map Tripo3D error codes to user-friendly messages
        let errorMessage = tripoData.message || 'Failed to create 3D generation task';
        let errorCode = 'TRIPO_ERROR';
        
        if (tripoData.code === 2010) {
          errorMessage = 'The 3D generation service is temporarily unavailable (provider credits exhausted). Please try again later or contact support.';
          errorCode = 'TRIPO_NO_CREDITS';
        } else if (tripoData.code === 2001) {
          errorMessage = 'Invalid image format. Please upload a valid image (PNG, JPG, WebP).';
          errorCode = 'TRIPO_INVALID_IMAGE';
        } else if (tripoData.code === 2002) {
          errorMessage = 'Image could not be downloaded. Please try uploading a different image.';
          errorCode = 'TRIPO_IMAGE_DOWNLOAD_FAILED';
        } else if (tripoData.code === 1001) {
          errorMessage = '3D service authentication failed. Please contact support.';
          errorCode = 'TRIPO_AUTH_ERROR';
        }
        
        await supabase
          .from('jobs')
          .update({ status: 'failed', output_data: { error: errorMessage, error_code: errorCode, tripo_code: tripoData.code } })
          .eq('id', job.id);
        
        return new Response(JSON.stringify({ 
          error: errorMessage,
          error_code: errorCode,
          credits_refunded: true
        }), {
          status: tripoData.code === 2010 ? 503 : 422,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      // Update job with Tripo task ID
      await supabase
        .from('jobs')
        .update({ 
          status: 'processing',
          input_data: { image_url, tripo_task_id: tripoData.data.task_id }
        })
        .eq('id', job.id);

      return new Response(JSON.stringify({
        success: true,
        task_id: tripoData.data.task_id,
        job_id: job.id,
        status: 'queued',
        credits_deducted: CREDIT_COST,
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Invalid action. Use "generate" or "poll".' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('Tripo3D generation error:', error);
    return new Response(JSON.stringify({ 
      error: error instanceof Error ? error.message : 'Unknown error occurred' 
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
