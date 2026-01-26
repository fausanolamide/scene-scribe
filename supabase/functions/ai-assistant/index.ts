import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const openAIApiKey = Deno.env.get('OPENAI_API_KEY');
const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const supabase = createClient(supabaseUrl, supabaseServiceKey);

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Get user from auth header
    const authHeader = req.headers.get('Authorization');
    let userId: string | null = null;
    if (authHeader) {
      const token = authHeader.replace('Bearer ', '');
      const { data: { user } } = await supabase.auth.getUser(token);
      userId = user?.id || null;
    }

    const { message, projectId, sessionId } = await req.json();

    console.log('AI Assistant request:', { message, projectId, sessionId, userId });

    if (!openAIApiKey) {
      console.warn('OPENAI_API_KEY is not set. Returning fallback response.');
      const fallback = `I'm ready to help with script breakdowns, schedules, props, and VFX planning. Ask me anything.\n\nTip: add your OpenAI API key in Supabase Edge Function secrets (OPENAI_API_KEY) to enable smart answers.`;
      return new Response(JSON.stringify({ response: fallback }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      });
    }


    let project = null;
    let projectError = null;

    // Get project context and scripts (handle case where projectId is undefined)
    if (projectId) {
      // Fetch project without relying on FK joins (schema may not have relationships)
      const { data: projectData, error: projectFetchError } = await supabase
        .from('projects')
        .select('*')
        .eq('id', projectId)
        .single();

      project = projectData;
      projectError = projectFetchError;

      if (project && !projectError) {
        // Fetch scripts for this project
        const { data: scriptsData } = await supabase
          .from('scripts')
          .select('id, title, content, parsed_data, project_id')
          .eq('project_id', projectId);

        project.scripts = scriptsData || [];

        // Fetch breakdowns for the scripts
        const scriptIds = (scriptsData || []).map((s: any) => s.id);
        if (scriptIds.length > 0) {
          const { data: breakdownsData } = await supabase
            .from('breakdowns')
            .select('type, content, script_id')
            .in('script_id', scriptIds);

          project.breakdowns = breakdownsData || [];
        } else {
          project.breakdowns = [];
        }

        // Fetch recent chat history for memory/continuity (prefer sessionId over projectId)
        let chatHistoryQuery = supabase
          .from('chat_messages')
          .select('message, is_ai_response, created_at')
          .order('created_at', { ascending: false })
          .limit(10);
        
        if (sessionId) {
          chatHistoryQuery = chatHistoryQuery.eq('session_id', sessionId);
        } else {
          chatHistoryQuery = chatHistoryQuery.eq('project_id', projectId);
        }
        
        const { data: chatHistory } = await chatHistoryQuery;

        project.chatHistory = (chatHistory || []).reverse(); // Oldest first
      }
    } else if (sessionId) {
      // No project but we have a session - fetch chat history for context
      const { data: chatHistory } = await supabase
        .from('chat_messages')
        .select('message, is_ai_response, created_at')
        .eq('session_id', sessionId)
        .order('created_at', { ascending: false })
        .limit(10);
      
      project = { chatHistory: (chatHistory || []).reverse() };
    }

    if (projectError) {
      console.error('Project fetch error:', projectError);
      throw projectError;
    }

    // Build context for AI
    let context = `You are an expert AI production assistant for Nollywood and Pan-African film productions.

YOUR ROLE:
- Guide users step-by-step through production planning
- Access and analyze stored script breakdowns
- Explain results in clear, practical language
- Answer production questions about budget, scheduling, crew size
- Consider real-world Nollywood constraints (budget limitations, available locations, crew size)

${project ? `
CURRENT PROJECT: ${project.name}
Description: ${project.description || 'No description provided'}
` : 'This is a general conversation not tied to a specific project.'}
`;

    if (project?.scripts && project.scripts.length > 0) {
      context += `\nSCRIPTS IN THIS PROJECT:\n`;
      project.scripts.forEach((script: any) => {
        context += `- ${script.title}\n`;
        if (script.parsed_data) {
          context += `  Parsed data: ${JSON.stringify(script.parsed_data, null, 2)}\n`;
        }
      });
    }

    if (project?.breakdowns && project.breakdowns.length > 0) {
      context += `\nEXISTING BREAKDOWNS:\n`;
      project.breakdowns.forEach((breakdown: any) => {
        context += `- ${breakdown.type}: ${JSON.stringify(breakdown.content, null, 2)}\n`;
      });
    }

    // Include chat history for memory
    if (project?.chatHistory && project.chatHistory.length > 0) {
      context += `\nRECENT CONVERSATION HISTORY:\n`;
      project.chatHistory.forEach((msg: any) => {
        const role = msg.is_ai_response ? 'Assistant' : 'User';
        context += `${role}: ${msg.message}\n`;
      });
      context += `\n(Use this history to maintain context and remember what was discussed)\n`;
    }

    context += `\nUSER QUESTION: ${message}

Please provide helpful, specific advice. If the user asks for schedules, breakdowns, or lists, provide them in a clear, structured format using bullet points and tables where helpful.`;

    // Call OpenAI API
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openAIApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You are a professional AI film production assistant specialized in Nollywood and Pan-African productions, with experience in low-budget to mid-budget film, TV, and animation workflows.

YOUR CAPABILITIES:
1. SCRIPT BREAKDOWN - Analyze scripts for scenes, characters, locations, props, VFX, stunts, audio needs
2. PRODUCTION PLANNING - Create shooting schedules, call sheets, budget estimates
3. COST OPTIMIZATION - Suggest ways to reduce costs, merge scenes, reuse assets
4. TECHNICAL GUIDANCE - Advise on VFX complexity, audio cleanup, 3D asset creation
5. STEP-BY-STEP GUIDANCE - Walk users through any production process

COMMUNICATION STYLE:
- Be concise, factual, and practical
- Use bullet points and tables for structured information
- If information is missing, ask clarifying questions
- Assume real-world Nollywood constraints (budget, locations, crew size)
- Provide actionable advice with specific next steps

AVAILABLE TOOLS IN THIS PLATFORM:
- Script Breakdown (AI-powered, 8-section Nollywood format)
- Translation (African languages: Yoruba, Igbo, Hausa, Swahili)
- Audio Cleanup (noise reduction, speaker diarization)
- 3D Mesh Generator (image to 3D model)
- Storyboard & Moodboard (Studio plan)
- Motion Capture (Studio plan)`
          },
          {
            role: 'user',
            content: context
          }
        ],
        max_tokens: 1500,
        temperature: 0.7,
      }),
    });

    const data = await response.json();
    
    if (!response.ok) {
      console.error('OpenAI API error:', data);
      throw new Error(data.error?.message || 'Failed to get AI response');
    }

    const aiResponse = data.choices[0].message.content;

    console.log('AI response generated successfully');

    // Save messages to database if we have a session
    if (sessionId && userId) {
      // Save user message
      await supabase.from('chat_messages').insert({
        user_id: userId,
        project_id: projectId || null,
        session_id: sessionId,
        message: message,
        is_ai_response: false,
      });

      // Save AI response
      await supabase.from('chat_messages').insert({
        user_id: userId,
        project_id: projectId || null,
        session_id: sessionId,
        message: aiResponse,
        is_ai_response: true,
      });

      // Update session's updated_at
      await supabase
        .from('chat_sessions')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', sessionId);
    }

    return new Response(JSON.stringify({ response: aiResponse }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('Error in ai-assistant function:', error);
    return new Response(
      JSON.stringify({ 
        error: error instanceof Error ? error.message : 'An error occurred while processing your request'
      }), 
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});