import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GROQ_API_KEY = Deno.env.get('GROQ_API_KEY');
const OPENAI_API_KEY = Deno.env.get('OPENAI_API_KEY');
const HF_API_TOKEN = Deno.env.get('HF_API_TOKEN');
const HF_TRANSLATOR_ENDPOINT = Deno.env.get('HF_TRANSLATOR_ENDPOINT') ||
  'https://router.huggingface.co/hf-inference/models/HelpMumHQ/AI-translator-eng-to-9ja';

// Practical upper bound to avoid model context overflows/timeouts.
// If you change this, also update frontend warnings.
const MAX_TRANSLATION_CHARS = 20_000;

// Clean and normalize text before translation
const preprocessText = (text: string): string => {
  return text
    // Normalize whitespace
    .replace(/[ \t]+/g, ' ')
    // Remove page numbers (common patterns)
    .replace(/^\s*\d+\s*$/gm, '')
    .replace(/^\s*-\s*\d+\s*-\s*$/gm, '')
    .replace(/^\s*Page \d+\s*$/gim, '')
    // Remove excessive newlines but preserve paragraph breaks
    .replace(/\n{3,}/g, '\n\n')
    // Trim each line
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .join('\n')
    .trim();
};

const splitIntoChunks = (text: string, maxChars: number) => {
  // First preprocess the text
  const cleanText = preprocessText(text);
  const lines = cleanText.split(/\r?\n/);
  const chunks: string[] = [];
  let current = "";

  for (const line of lines) {
    const next = current.length === 0 ? line : `${current}\n${line}`;
    if (next.length > maxChars) {
      if (current.length > 0) chunks.push(current);
      // If a single line is huge, try to split at sentence boundaries
      if (line.length > maxChars) {
        const sentences = line.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [line];
        let sentenceChunk = '';
        for (const sentence of sentences) {
          if ((sentenceChunk + sentence).length > maxChars) {
            if (sentenceChunk) chunks.push(sentenceChunk.trim());
            sentenceChunk = sentence;
          } else {
            sentenceChunk += sentence;
          }
        }
        if (sentenceChunk.trim()) chunks.push(sentenceChunk.trim());
        current = "";
      } else {
        current = line;
      }
    } else {
      current = next;
    }
  }

  if (current.length > 0) chunks.push(current);
  return chunks;
};

const languageCodeToHF = (lang: string) => {
  const normalized = lang.toLowerCase();
  if (normalized === 'yoruba' || normalized === 'yo') return 'yo';
  if (normalized === 'igbo' || normalized === 'ig') return 'ig';
  if (normalized === 'hausa' || normalized === 'ha') return 'ha';
  if (normalized === 'french' || normalized === 'fr') return 'fr';
  if (normalized === 'portuguese' || normalized === 'pt') return 'pt';
  if (normalized === 'arabic' || normalized === 'ar') return 'ar';
  if (normalized === 'swahili' || normalized === 'sw') return 'sw';
  if (normalized === 'amharic' || normalized === 'am') return 'am';
  return normalized;
};

const normalizeHFEndpoint = (endpoint: string) => {
  const trimmed = String(endpoint || '').trim();
  if (!trimmed) return '';

  // Hugging Face deprecated api-inference.huggingface.co (returns 410 Gone). Migrate automatically.
  if (trimmed.includes('api-inference.huggingface.co')) {
    // Old style: https://api-inference.huggingface.co/models/<model>
    // New style (provider explicitly set to HF Inference):
    // https://router.huggingface.co/hf-inference/models/<model>
    return trimmed.replace(
      'https://api-inference.huggingface.co/models/',
      'https://router.huggingface.co/hf-inference/models/'
    );
  }

  // If the user passes a model id instead of a URL.
  if (!/^https?:\/\//i.test(trimmed)) {
    const modelId = trimmed.replace(/^models\//i, '');
    return `https://router.huggingface.co/hf-inference/models/${modelId}`;
  }

  // If they used router.huggingface.co/models/<model>, add provider prefix.
  if (trimmed.startsWith('https://router.huggingface.co/models/')) {
    return trimmed.replace(
      'https://router.huggingface.co/models/',
      'https://router.huggingface.co/hf-inference/models/',
    );
  }

  return trimmed;
};

async function callHFTranslate(args: {
  token: string;
  endpoint: string;
  srcLang: string;
  tgtLang: string;
  text: string;
}) {
  const normalizedEndpoint = normalizeHFEndpoint(args.endpoint);
  if (!normalizedEndpoint) {
    throw new Error('HF translator endpoint is not configured');
  }

  // HF Serverless Inference can return 503 while model spins up.
  const maxAttempts = 3;
  let lastErr: string | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(normalizedEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${args.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inputs: args.text,
        parameters: {
          src_lang: args.srcLang,
          tgt_lang: args.tgtLang,
        },
      }),
    });

    const bodyText = await res.text().catch(() => '');
    let bodyJson: any = null;
    try {
      bodyJson = bodyText ? JSON.parse(bodyText) : null;
    } catch {
      bodyJson = null;
    }

    if (res.ok) {
      // Common HF translation outputs:
      // - [{"translation_text":"..."}]
      // - [{"generated_text":"..."}]
      // - {"generated_text":"..."}
      if (Array.isArray(bodyJson) && bodyJson[0]) {
        const v = bodyJson[0].translation_text || bodyJson[0].generated_text;
        if (typeof v === 'string') return v;
      }
      if (bodyJson && typeof bodyJson.generated_text === 'string') return bodyJson.generated_text;
      if (typeof bodyText === 'string' && bodyText.trim().length > 0) return bodyText;
      throw new Error('HF returned an unexpected response format');
    }

    // Handle cold start / loading
    const isLoading = bodyJson?.error && String(bodyJson.error).toLowerCase().includes('loading');
    const estimated = typeof bodyJson?.estimated_time === 'number' ? bodyJson.estimated_time : null;
    lastErr = bodyJson?.error || bodyText || res.statusText;

    if (res.status === 503 && isLoading && attempt < maxAttempts) {
      const waitMs = Math.min(10_000, Math.max(1500, Math.round((estimated ?? 2) * 1000)));
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }

    throw new Error(`HF translation failed (${res.status}): ${lastErr || 'Unknown error'}`);
  }

  throw new Error(`HF translation failed: ${lastErr || 'Unknown error'}`);
}

async function callGroqTranslate(
  groqKey: string,
  model: string,
  languageName: string,
  chunk: string,
) {
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${groqKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content: `You are a professional translator specializing in film/TV scripts.

Translate the following text to ${languageName}. The source text may be in any language.

Rules:
- Translate EVERYTHING including scene headings, action lines, dialogue, and formatting terms.
- Translate screenplay terms: "FADE IN" → equivalent in ${languageName}, "INT." → "Interior" equivalent, "EXT." → "Exterior" equivalent, "DAY/NIGHT" → time equivalents.
- Translate ALL text including character actions, scene descriptions, and technical directions.
- Output ONLY the translated text with NO explanations.
- Preserve the original paragraph structure and line breaks.
- Keep character names and proper nouns (places) unchanged unless they have standard translations.
- Maintain screenplay formatting style (uppercase for character names, scene headings, etc.).
`,
        },
        { role: 'user', content: chunk },
      ],
      max_tokens: 4000,
      temperature: 0.2,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    throw new Error(`Groq translation failed (${response.status}): ${errorBody || response.statusText}`);
  }

  const data = await response.json();
  return String(data.choices?.[0]?.message?.content || '');
}

async function callOpenAITranslate(
  openaiKey: string,
  model: string,
  languageName: string,
  chunk: string,
) {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${openaiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content: `You are a professional translator specializing in film/TV scripts.

Translate the following text to ${languageName}. The source text may be in any language.

Rules:
- Translate EVERYTHING including scene headings, action lines, dialogue, and formatting terms.
- Translate screenplay terms: "FADE IN" → equivalent in ${languageName}, "INT." → "Interior" equivalent, "EXT." → "Exterior" equivalent, "DAY/NIGHT" → time equivalents.
- Translate ALL text including character actions, scene descriptions, and technical directions.
- Output ONLY the translated text with NO explanations.
- Preserve the original paragraph structure and line breaks.
- Keep character names and proper nouns (places) unchanged unless they have standard translations.
- Maintain screenplay formatting style (uppercase for character names, scene headings, etc.).
`,
        },
        { role: 'user', content: chunk },
      ],
      temperature: 0.2,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    throw new Error(`OpenAI translation failed (${response.status}): ${errorBody || response.statusText}`);
  }

  const data = await response.json();
  return String(data.choices?.[0]?.message?.content || '');
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    if (!GROQ_API_KEY && !OPENAI_API_KEY && !HF_API_TOKEN) {
      throw new Error('No translation provider configured (set GROQ_API_KEY, OPENAI_API_KEY, or HF_API_TOKEN)');
    }

    if (!GROQ_API_KEY) {
      console.warn('Warning: GROQ_API_KEY not set. If OpenAI fails, translations will fail.');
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

    if (typeof scriptText === 'string' && scriptText.length > MAX_TRANSLATION_CHARS) {
      return new Response(
        JSON.stringify({
          error: `Text is too large (${scriptText.length.toLocaleString()} chars). Limit is ${MAX_TRANSLATION_CHARS.toLocaleString()} characters. Please split into parts and translate separately.`,
          max_chars: MAX_TRANSLATION_CHARS,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 413 }
      );
    }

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

    // Process each target language
    const targetLanguages = Array.isArray(targetLangs) ? targetLangs : [targetLangs];
    
    for (const targetLang of targetLanguages) {
      const languageName = languageNames[targetLang.toLowerCase()] || targetLang;
      
      try {
        const normalizedTarget = String(targetLang).toLowerCase();
        const isYorubaIgbo = ['yoruba', 'igbo', 'yo', 'ig'].includes(normalizedTarget);

        // 1) HF model is deprecated, skip it entirely
        const useHF = false;

        // 2) Prefer OpenAI for Yoruba/Igbo when available.
        const useOpenAI = !!OPENAI_API_KEY && isYorubaIgbo;

        // 3) Otherwise fallback to Groq.
        const useGroq = !useHF && !useOpenAI;

        console.log(
          `Translating to ${languageName} using ` +
            (useOpenAI ? 'OpenAI' : 'Groq') +
            '...'
        );

        const chunks = splitIntoChunks(String(scriptText), 4500);
        const translatedChunks: string[] = [];

        for (const chunk of chunks) {
          if (!chunk.trim()) continue;

          let translatedChunk = '';
          
          // Try OpenAI first for Yoruba/Igbo if configured
          if (useOpenAI) {
            try {
              translatedChunk = await callOpenAITranslate(OPENAI_API_KEY!, 'gpt-4o-mini', languageName, chunk);
            } catch (error) {
              console.log(`OpenAI failed, falling back to Groq: ${error.message}`);
              // Fallback to Groq if OpenAI fails
              if (!GROQ_API_KEY) {
                throw new Error('OpenAI failed and Groq is not configured');
              }
              translatedChunk = await callGroqTranslate(GROQ_API_KEY, 'llama-3.3-70b-versatile', languageName, chunk);
            }
          } else {
            // Use Groq directly
            translatedChunk = await callGroqTranslate(GROQ_API_KEY!, 'llama-3.3-70b-versatile', languageName, chunk);
          }

          translatedChunks.push(translatedChunk);
        }

        const translatedText = translatedChunks.join('\n');
        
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
                model: useHF
                  ? 'HelpMumHQ/AI-translator-eng-to-9ja'
                  : useOpenAI
                    ? 'gpt-4o-mini'
                    : 'llama-3.3-70b-versatile'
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
      model: "auto (HF HelpMum for Yoruba/Igbo when available)",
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