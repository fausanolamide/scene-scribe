import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GROQ_API_KEY = Deno.env.get('GROQ_API_KEY');

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    if (!GROQ_API_KEY) {
      throw new Error('GROQ_API_KEY is not set');
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    // Get user from auth header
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
    const { scriptText, targetLangs, projectId } = body;

    if (!scriptText || !targetLangs) {
      return new Response(
        JSON.stringify({ error: "scriptText and targetLangs are required" }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
      );
    }

    console.log('Breakdown translate request:', { targetLangs, textLength: scriptText.length });

    // Check user credits (5 credits per translation)
    const CREDIT_COST = 5;
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('credits_remaining')
      .eq('id', user.id)
      .single();

    if (profileError || !profile || profile.credits_remaining < CREDIT_COST) {
      return new Response(
        JSON.stringify({ error: `Insufficient credits. Need ${CREDIT_COST} credits for translation.` }),
        { status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Deduct credits
    await supabase
      .from('profiles')
      .update({ credits_remaining: profile.credits_remaining - CREDIT_COST })
      .eq('id', user.id);

    // Language name mapping for prompts
    const languageNames: Record<string, string> = {
      'yoruba': 'Yoruba',
      'igbo': 'Igbo', 
      'hausa': 'Hausa',
      'swahili': 'Swahili',
      'amharic': 'Amharic',
      'french': 'French',
      'portuguese': 'Portuguese',
      'arabic': 'Arabic'
    };

    const translations: Record<string, string> = {};

    // Process each target language using Groq LLM
    const targetLanguages = Array.isArray(targetLangs) ? targetLangs : [targetLangs];
    
    for (const targetLang of targetLanguages) {
      const languageName = languageNames[targetLang.toLowerCase()] || targetLang;
      
      try {
        console.log(`Translating to ${languageName} using Groq...`);
        
        // Limit text length for translation (Groq has context limits)
        const textToTranslate = scriptText.substring(0, 6000);
        
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${GROQ_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: 'llama-3.3-70b-versatile',
            messages: [
              {
                role: 'system',
                content: `You are a professional translator specializing in African languages. Translate the following English text to ${languageName}. 
                
Provide ONLY the translation, no explanations or notes. Maintain the original formatting, including line breaks and paragraph structure. For film/TV scripts, preserve character names, scene headings (INT./EXT.), and action descriptions format.`
              },
              {
                role: 'user',
                content: textToTranslate
              }
            ],
            max_tokens: 4000,
            temperature: 0.3
          }),
        });

        if (!response.ok) {
          const errorBody = await response.text();
          console.error(`Groq translation error for ${languageName}:`, errorBody);
          throw new Error(`Translation failed: ${response.status}`);
        }

        const data = await response.json();
        const translatedText = data.choices?.[0]?.message?.content || '';
        
        if (translatedText) {
          translations[targetLang] = translatedText;
          console.log(`Successfully translated to ${languageName}`);

          // Store translation in Supabase
          const fileName = `translation_${targetLang}_${Date.now()}.txt`;
          
          try {
            await supabase.from('user_assets').insert({
              user_id: user.id,
              project_id: projectId || null,
              filename: fileName,
              file_url: `data:text/plain;base64,${btoa(unescape(encodeURIComponent(translatedText)))}`,
              file_type: 'script',
              storage_path: `translations/${user.id}/${fileName}`,
              metadata: {
                originalText: scriptText.substring(0, 100) + '...',
                sourceLanguage: 'English',
                targetLanguage: languageName,
                translationLength: translatedText.length,
                translationType: 'script_translation',
                model: 'llama-3.3-70b-versatile'
              },
              processing_status: 'completed'
            });
          } catch (storageError) {
            console.warn('Failed to store translation:', storageError);
          }
        }

      } catch (translationError) {
        console.error(`Translation failed for ${languageName}:`, translationError);
        translations[targetLang] = `Translation failed: ${translationError instanceof Error ? translationError.message : String(translationError)}`;
      }
    }

    console.log('Breakdown translate completed successfully');

    return new Response(JSON.stringify({
      success: true,
      translations: translations,
      model: "llama-3.3-70b-versatile",
      supportedLanguages: Object.keys(languageNames)
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    });

  } catch (error) {
    console.error('Error in breakdown-translate function:', error);
    return new Response(JSON.stringify({ 
      error: error instanceof Error ? error.message : String(error),
      fallbackMessage: "Translation service temporarily unavailable. Please try again later."
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500,
    });
  }
});