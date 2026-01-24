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
      const pollResponse = await fetch(`https://api.tripo3d.ai/v2/openapi/task/${task_id}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${TRIPO3D_API_KEY}`,
        },
      });

      const pollData: TaskResponse = await pollResponse.json();
      
      if (pollData.code !== 0) {
        throw new Error(pollData.message || 'Failed to poll task');
      }

      return new Response(JSON.stringify({
        success: true,
        task_id: pollData.data.task_id,
        status: pollData.data.status,
        progress: pollData.data.progress || 0,
        output: pollData.data.output,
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

      // Check user credits
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('credits')
        .eq('id', user.id)
        .single();

      if (profileError || !profile) {
        throw new Error('Failed to fetch user profile');
      }

      if (profile.credits < CREDIT_COST) {
        return new Response(JSON.stringify({ 
          error: `Insufficient credits. You need ${CREDIT_COST} credits, but have ${profile.credits}.` 
        }), {
          status: 402,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      // Create Tripo3D task
      const tripoResponse = await fetch('https://api.tripo3d.ai/v2/openapi/task', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${TRIPO3D_API_KEY}`,
        },
        body: JSON.stringify({
          type: 'image_to_model',
          file: {
            type: 'url',
            url: image_url,
          },
        }),
      });

      const tripoData: TaskResponse = await tripoResponse.json();

      if (tripoData.code !== 0) {
        throw new Error(tripoData.message || 'Failed to create 3D generation task');
      }

      // Deduct credits
      const { error: creditError } = await supabase.rpc('deduct_credits', {
        user_id: user.id,
        amount: CREDIT_COST,
      });

      if (creditError) {
        console.error('Failed to deduct credits:', creditError);
        // Continue anyway - task was already created
      }

      // Log the job
      await supabase.from('asset_jobs').insert({
        user_id: user.id,
        type: '3d_generation',
        status: 'processing',
        input_data: { image_url, tripo_task_id: tripoData.data.task_id },
        credits_used: CREDIT_COST,
      });

      return new Response(JSON.stringify({
        success: true,
        task_id: tripoData.data.task_id,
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
