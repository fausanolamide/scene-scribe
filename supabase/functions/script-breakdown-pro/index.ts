import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const GROQ_API_KEY = Deno.env.get('GROQ_API_KEY');

// Practical upper bound to avoid Groq request-size/TPM rejections.
// If you change this, also update the frontend warnings.
const MAX_SCRIPT_CHARS = 20_000;

// Groq on-demand tier commonly rejects single requests exceeding ~12k tokens (input + requested output).
// We stay below it to avoid "Request too large" failures.
const GROQ_REQUEST_TOKEN_BUDGET = 11_000;

const estimateTokens = (text: string) => {
  // Rough heuristic: English-ish text averages ~3-4 chars/token.
  // We use /3 to be conservative for scripts (short tokens, lots of punctuation/names).
  return Math.ceil(text.length / 3);
};

const ensureGroqBudget = async (args: {
  supabase: ReturnType<typeof createClient>;
  jobId: string;
  label: string;
  messages: Array<{ role: string; content: string }>;
  requestedMaxTokens: number;
  maxChars: number;
}) => {
  const inputText = args.messages.map((m) => m.content).join("\n\n");
  const estimatedInput = estimateTokens(inputText);
  const estimatedTotal = estimatedInput + args.requestedMaxTokens;

  if (estimatedTotal > GROQ_REQUEST_TOKEN_BUDGET) {
    const message =
      `${args.label}: request too large for Groq on this tier. ` +
      `Estimated tokens (input+output) ~${estimatedTotal.toLocaleString()} exceeds budget ${GROQ_REQUEST_TOKEN_BUDGET.toLocaleString()}. ` +
      `Please split the script into smaller parts (limit ~${args.maxChars.toLocaleString()} characters).`;

    await args.supabase.from('jobs').update({
      status: 'failed',
      error_message: message,
      completed_at: new Date().toISOString(),
    }).eq('id', args.jobId);

    return new Response(JSON.stringify({ error: message, max_chars: args.maxChars }), {
      status: 413,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  return null;
};

interface BreakdownScene {
  scene_number: number;
  slugline: string;
  int_ext: 'INT' | 'EXT';
  time: 'DAY' | 'NIGHT' | 'MORNING' | 'EVENING';
  location: string;
  description: string;
  complexity: 'low' | 'medium' | 'high';
  characters: string[];
  props: string[];
  wardrobe: string[];
  vfx_sfx: string[];
  production_notes: string[];
  estimated_pages: number;
}

interface ComprehensiveBreakdown {
  scenes: BreakdownScene[];
  characters: {
    name: string;
    type: 'lead' | 'supporting' | 'extra';
    scene_count: number;
    scenes: number[];
    special_requirements: string[];
  }[];
  locations: { 
    name: string; 
    type: 'practical' | 'studio' | 'cgi';
    reusability: 'one-off' | 'multiple';
    access_notes: string;
    scenes: number[]; 
  }[];
  props: { 
    name: string; 
    scenes: number[]; 
    special_handling: string; 
  }[];
  costumes_makeup: { 
    character: string; 
    costume_changes: number;
    costume_items?: string[];
    special_makeup: string[];
    cultural_references: string[];
  }[];
  wardrobe?: { 
    character: string; 
    items: string[]; 
    changes: number; 
  }[];
  vfx_requirements: { 
    type: string; 
    complexity: 'low' | 'medium' | 'high'; 
    scenes: number[];
    can_be_practical: 'yes' | 'no' | 'hybrid';
  }[];
  stunts_action: {
    type: string;
    risk_level: 'low' | 'medium' | 'high';
    safety_notes: string;
    coordinator_required: boolean;
    scenes: number[];
  }[];
  audio_sound: {
    dialogue_challenges: string[];
    foley_requirements: string[];
    adr_likely: boolean;
    special_sound_design: string[];
  };
  production_optimization: {
    cost_saving_suggestions: string[];
    scenes_to_merge: number[][];
    reusable_assets: string[];
    vfx_simplifications: string[];
  };
  statistics: {
    total_scenes: number;
    total_pages: number;
    total_characters: number;
    total_locations: number;
    shooting_days_estimate: number;
  };
  script_type?: 'animation' | 'live_action';
}

serve(async (req) => {
  console.log('script-breakdown-pro: Request received');
  
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  let jobId: string | null = null;
  
  try {
    console.log('Step 0: Checking GROQ_API_KEY...');
    if (!GROQ_API_KEY) {
      throw new Error('GROQ_API_KEY not configured');
    }
    console.log('GROQ_API_KEY found, length:', GROQ_API_KEY.length);

    console.log('Creating Supabase client...');
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    console.log('Parsing request body...');
    const body = await req.json();
    const scriptText = body.scriptText;
    const projectId = body.projectId;
    const translateTo = body.translateTo || [];
    const isServiceCall = body.isServiceCall === true;
    jobId = body.jobId; // Assign to outer variable for error handling
    console.log('Body parsed - jobId:', jobId, 'isServiceCall:', isServiceCall, 'scriptText length:', scriptText?.length);

    let userId: string;

    // Handle service-to-service calls (from trigger-jobs)
    if (isServiceCall) {
      console.log('Service-to-service call detected, fetching user from job...');
      
      if (!jobId) {
        return new Response(JSON.stringify({ error: 'jobId required for service calls' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
      
      // Get user_id from the job record
      const { data: jobData, error: jobFetchError } = await supabase
        .from('jobs')
        .select('user_id')
        .eq('id', jobId)
        .single();
      
      if (jobFetchError || !jobData) {
        console.log('Failed to fetch job:', jobFetchError?.message);
        return new Response(JSON.stringify({ error: 'Job not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
      
      userId = jobData.user_id;
      console.log('User ID from job:', userId);
    } else {
      // Regular user-initiated call - verify JWT
      console.log('Checking authorization header...');
      const authHeader = req.headers.get('Authorization');
      if (!authHeader) {
        console.log('No authorization header found');
        return new Response(JSON.stringify({ error: 'No authorization header' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }

      console.log('Verifying user...');
      const { data: { user }, error: userError } = await supabase.auth.getUser(
        authHeader.replace('Bearer ', '')
      );

      if (userError || !user) {
        console.log('User verification failed:', userError?.message);
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
      console.log('User verified:', user.id);
      userId = user.id;
    }

    if (!scriptText || !jobId) {
      return new Response(JSON.stringify({ error: 'scriptText and jobId required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    if (typeof scriptText === 'string' && scriptText.length > MAX_SCRIPT_CHARS) {
      const message = `Script is too long (${scriptText.length.toLocaleString()} chars). Limit is ${MAX_SCRIPT_CHARS.toLocaleString()} characters. Please split the script into parts and run breakdown per part.`;

      await supabase.from('jobs').update({
        status: 'failed',
        error_message: message,
        completed_at: new Date().toISOString(),
      }).eq('id', jobId);

      return new Response(JSON.stringify({ error: message, max_chars: MAX_SCRIPT_CHARS }), {
        status: 413,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Token-budget guard (prevents Groq TPM "request too large" errors)
    const segmentationMessages = [
      {
        role: 'system',
        content: `You are a professional film production assistant specialized in Nollywood and Pan-African productions, with experience in low-budget to mid-budget film, TV, and animation workflows.

Your task is to:
1. DETECT if the script is ANIMATION or LIVE-ACTION based on format, descriptions, and context.
2. SEGMENT the script into scenes.
3. Produce a clear, structured breakdown that can be used directly by a producer, director, or production manager.

Be concise, factual, and practical. Assume real-world Nollywood constraints (budget, locations, crew size). Return ONLY valid JSON object with "script_type" and "scenes".

IMPORTANT: Analyze ONLY the provided text. Do NOT invent concepts, scenes, or characters not present in the script. If the script is short, analyze only what is there.`,
      },
      {
        role: 'user',
        content: `Segment this script into scenes.
        
CRITICAL STEP 1: Determine if this is an "animation" or "live_action" script. 
- Look for "Animation", "Toon", "CGI", "Hybrid", "3D", "2D" in the Title/Genre/Format lines.
- If ambiguous but contains "Voice" instead of "Character" or impossible physics, lean towards "animation".

CRITICAL STEP 2: Segment per scene.

For each scene extract:
- scene_number
- slugline (e.g., "INT. OFFICE - DAY")
- int_ext (INT or EXT)
- time (DAY, NIGHT, MORNING, EVENING)
- location (specific place name)
- description (1-2 line action summary)
- complexity (low/medium/high - based on Nollywood production constraints)
- estimated_pages (0.125 increments)

Return as JSON object:
{
  "script_type": "animation|live_action",
  "scenes": [...]
}

Script:

${scriptText}`,
      },
    ];

    const tooLarge = await ensureGroqBudget({
      supabase,
      jobId,
      label: 'Segmentation',
      messages: segmentationMessages,
      requestedMaxTokens: 2000,
      maxChars: MAX_SCRIPT_CHARS,
    });

    if (tooLarge) return tooLarge;

    // Check user credits (15 credits per script breakdown)
    const CREDIT_COST = 15;
    console.log('Checking user credits...');
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('credits_remaining')
      .eq('id', userId)
      .single();

    if (profileError) {
      console.error('Failed to fetch profile:', profileError);
      throw new Error('Failed to check user credits');
    }

    if (!profile || profile.credits_remaining < CREDIT_COST) {
      console.log('Insufficient credits:', profile?.credits_remaining || 0);
      
      // Update job status to failed
      await supabase.from('jobs').update({
        status: 'failed',
        error_message: `Insufficient credits. Need ${CREDIT_COST} credits for script breakdown.`,
        completed_at: new Date().toISOString()
      }).eq('id', jobId);

      return new Response(
        JSON.stringify({ error: `Insufficient credits. Need ${CREDIT_COST} credits for script breakdown.` }),
        { status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`User has ${profile.credits_remaining} credits, deducting ${CREDIT_COST}...`);

    // Deduct credits before processing
    const { error: deductError } = await supabase
      .from('profiles')
      .update({ 
        credits_remaining: profile.credits_remaining - CREDIT_COST,
        credits_used: (profile as any).credits_used ? (profile as any).credits_used + CREDIT_COST : CREDIT_COST
      })
      .eq('id', userId);

    if (deductError) {
      console.error('Failed to deduct credits:', deductError);
      throw new Error('Failed to deduct credits');
    }

    console.log(`Credits deducted. New balance: ${profile.credits_remaining - CREDIT_COST}`);

    console.log(`Processing script breakdown for job ${jobId}, length: ${scriptText.length}`);

    // Update job status to processing
    console.log('Updating job status to processing...');
    await supabase.from('jobs').update({
      status: 'processing',
      updated_at: new Date().toISOString()
    }).eq('id', jobId);

    // STEP 1: Segment script using Groq (Llama 3.3)
    console.log('Step 1: Calling Groq for segmentation...');
    const segmentationResponse = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${GROQ_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: segmentationMessages,
        // Keep requested output bounded to stay under Groq tier limits
        max_tokens: 2000,
      }),
    });

    if (!segmentationResponse.ok) {
      const errorBody = await segmentationResponse.text();
      console.error('Groq segmentation error:', errorBody);
      throw new Error(`Segmentation failed: ${segmentationResponse.status} - ${errorBody}`);
    }

    const segmentData = await segmentationResponse.json();
    let scenes: BreakdownScene[] = [];
    let scriptType: 'animation' | 'live_action' = 'live_action';
    
    try {
      const content = segmentData.choices[0].message.content;
      // improved regex to capture the outermost JSON object or array
      const jsonMatch = content.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
      
      if (jsonMatch) {
        let parsed;
        try {
            parsed = JSON.parse(jsonMatch[0]);
        } catch (parseError) {
            // Fallback: try to find the first '{' and the last '}'
            const start = content.indexOf('{');
            const end = content.lastIndexOf('}');
            if (start !== -1 && end !== -1) {
                parsed = JSON.parse(content.substring(start, end + 1));
            } else {
                throw parseError;
            }
        }
        
        // Handle both array (legacy) and object (new) formats
        if (Array.isArray(parsed)) {
            scenes = parsed;
        } else {
            scenes = parsed.scenes || [];
            scriptType = parsed.script_type || 'live_action';
        }

        scenes = scenes.map((s: any, idx: number) => ({
          ...s,
          scene_number: s.scene_number || idx + 1,
          complexity: s.complexity || 'medium',
          characters: [],
          props: [],
          wardrobe: [],
          vfx_sfx: [],
          production_notes: []
        }));
      }
    } catch (e) {
      console.error('Failed to parse segmentation:', e);
      throw new Error('Failed to parse script scenes');
    }

    console.log(`Segmented into ${scenes.length} scenes. Detected Script Type: ${scriptType}`);

    // STEP 2: Extract comprehensive 8-section breakdown using Groq
    console.log('Step 2: Extracting comprehensive breakdown with Groq...');
    
    // Customize prompts based on script type
    const isAnimation = scriptType === 'animation';
    
    const vfxPrompt = isAnimation 
      ? `6. ANIMATION ASSETS & RIGGING: type (Character Model, Rigging, Background Paint, 2D Asset, 3D Asset), scenes, complexity`
      : `6. VFX/CGI: type (rotoscoping, cleanup, set extension, CGI, FX), scenes, complexity, can be done practically? (yes/no/hybrid)`;

    const locationPrompt = isAnimation
        ? `3. ENVIRONMENTS/BACKGROUNDS: name, type (2D Painted/3D Modelled), reusability`
        : `3. LOCATIONS: name, type (practical/studio/cgi), reusability (one-off/multiple), access_notes (noise, permits, challenges)`;

    const costumePrompt = `5. COSTUMES & MAKEUP: character, costume changes, costume_items (ARRAY of strings, e.g. ["Red dress", "Police Uniform", "Torn shirt"]), color palettes, accessories (ARRAY of strings, e.g. ["Coral beads", "Gold watch"]), special makeup. IMPORTANT: Look for explicit "COSTUME:" tags in the script, as well as descriptions like "wearing", "dressed in", or specific attire mentioned in action lines or character introductions.`;

    const breakdownResponse = await fetch('https://api.groq.com/openai/v1/chat/completions', {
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
            content: `You are a professional film production assistant specialized in Nollywood and Pan-African productions.
            
Script Type Detected: ${scriptType.toUpperCase()}

Script Type Detected: ${scriptType.toUpperCase()}

Analyze the script and produce a clear, structured, production-ready breakdown. Be concise, factual, and practical. Return ONLY valid JSON.

CRITICAL INSTRUCTION: You must ONLY extract information explicitly present in the script. Do NOT hallucinate or invent characters, names, or scenes. If a character is called "Zar", do NOT rename them "Kola". If the script has 2 scenes, do NOT invent Scene 3. Analyze ONLY the text provided.`
          },
          {
            role: 'user',
            content: `Analyze this script and extract a comprehensive 8-section breakdown:

1. SCENE DETAILS: For each scene - characters, props, wardrobe items (EXTRACT from descriptions and "COSTUME:" tags), VFX/SFX needs, production notes
2. CHARACTERS: name, role type (lead/supporting/extra), scene count, special requirements (makeup, prosthetics, accents, doubles)
${locationPrompt}
4. PROPS: name, scenes used, special handling (hero prop, breakaway, digital duplicate)
${costumePrompt}
${vfxPrompt}
7. STUNTS/ACTION: type, risk level (low/medium/high), safety notes, coordinator required?
8. AUDIO & SOUND: dialogue challenges, foley requirements, ADR likely needed?, special sound design elements

EXAMPLE:
SCRIPT SNIPPET:
"SCENE 2: INT. LAB
Okoro enters.
COSTUME: Okoro wears a white tech-agbada.
Zar (V.O.): hello."

EXPECTED JSON EXTRACT:
{
  "scene_details": [{"scene_number": 2, "wardrobe": ["White tech-agbada"], ...}],
  "costumes_makeup": [{"character": "Okoro", "costume_items": ["White tech-agbada"], ...}],
  ...
}

Also provide PRODUCTION OPTIMIZATION NOTES:
- Cost-saving suggestions
- Scenes that can be merged
- Reusable assets/locations
- VFX shots that could be simplified or avoided

Return as JSON:
{
  "scene_details": [{"scene_number": 1, "characters": [], "props": [], "wardrobe": [], "vfx_sfx": [], "production_notes": []}],
  "characters": [{"name": "", "type": "lead|supporting|extra", "scenes": [], "special_requirements": []}],
  "locations": [{"name": "", "type": "practical|studio|cgi", "reusability": "one-off|multiple", "access_notes": "", "scenes": []}],
  "props": [{"name": "", "scenes": [], "special_handling": ""}],
  "costumes_makeup": [{"character": "", "costume_changes": 1, "costume_items": [], "special_makeup": [], "cultural_references": []}],
  "vfx_requirements": [{"type": "", "complexity": "low|medium|high", "scenes": [], "can_be_practical": "yes|no|hybrid"}],
  "stunts_action": [{"type": "", "risk_level": "low|medium|high", "safety_notes": "", "coordinator_required": false, "scenes": []}],
  "audio_sound": {"dialogue_challenges": [], "foley_requirements": [], "adr_likely": false, "special_sound_design": []},
  "production_optimization": {"cost_saving_suggestions": [], "scenes_to_merge": [], "reusable_assets": [], "vfx_simplifications": []}
}

Script:
${scriptText}`
          }
        ],
        max_tokens: 4000,
        temperature: 0.3
      }),
    });

    if (!breakdownResponse.ok) {
      const errorBody = await breakdownResponse.text();
      console.error('Groq breakdown error:', errorBody);
      throw new Error(`Breakdown extraction failed: ${breakdownResponse.status} - ${errorBody}`);
    }

    const breakdownData = await breakdownResponse.json();
    let extracted: any = {};
    
    try {
      const content = breakdownData.choices[0].message.content;
      console.log('RAW LLM BREAKDOWN OUTPUT:', content.substring(0, 500) + '...'); // Log first 500 chars to check structure
      const jsonMatch = content.match(/(\{[\s\S]*\})/);
      if (jsonMatch) {
        extracted = JSON.parse(jsonMatch[0]);
        console.log('EXTRACTED COSTUMES:', JSON.stringify(extracted.costumes_makeup));
        console.log('EXTRACTED SCENE DETAILS (WARDROBE):', JSON.stringify(extracted.scene_details?.map((s:any) => s.wardrobe)));
      }
    } catch (e) {
      console.error('Failed to parse breakdown:', e);
      extracted = {
        scene_details: [],
        characters: [],
        props: [],
        locations: [],
        costumes_makeup: [],
        vfx_requirements: [],
        stunts_action: [],
        audio_sound: { dialogue_challenges: [], foley_requirements: [], adr_likely: false, special_sound_design: [] },
        production_optimization: { cost_saving_suggestions: [], scenes_to_merge: [], reusable_assets: [], vfx_simplifications: [] }
      };
    }

    // Merge scene details
    if (extracted.scene_details && Array.isArray(extracted.scene_details)) {
      extracted.scene_details.forEach((detail: any) => {
        const scene = scenes.find(s => s.scene_number === detail.scene_number);
        if (scene) {
          scene.characters = detail.characters || [];
          scene.props = detail.props || [];
          scene.wardrobe = detail.wardrobe || [];
          scene.vfx_sfx = detail.vfx_sfx || [];
          scene.production_notes = detail.production_notes || [];
        }
      });
    }

    // Build comprehensive 8-section breakdown
    const breakdown: ComprehensiveBreakdown = {
      scenes,
      characters: (extracted.characters || []).map((c: any) => ({
        name: c.name || '',
        type: c.type || 'supporting',
        scene_count: c.scenes?.length || 0,
        scenes: c.scenes || [],
        special_requirements: c.special_requirements || []
      })),
      locations: (extracted.locations || []).map((l: any) => ({
        name: l.name || '',
        type: l.type || 'practical',
        reusability: l.reusability || 'one-off',
        access_notes: l.access_notes || '',
        scenes: l.scenes || []
      })),
      props: (extracted.props || []).map((p: any) => ({
        name: p.name || '',
        scenes: p.scenes || [],
        special_handling: p.special_handling || ''
      })),
      costumes_makeup: extracted.costumes_makeup || [],
      wardrobe: (() => {
        // Primary source: global summary from costumes_makeup
        const globalWardrobe = (extracted.costumes_makeup || []).map((c: any) => ({
            character: c.character || '',
            items: Array.isArray(c.costume_items) 
                ? c.costume_items 
                : (typeof c.costume_items === 'string' ? [c.costume_items] : (c.cultural_references || [])),
            changes: c.costume_changes || 0
        }));
        
        console.log('GLOBAL WARDROBE FROM COSTUMES_MAKEUP:', JSON.stringify(globalWardrobe));

        // Secondary source: gather from scene details if global is empty
        if (globalWardrobe.length === 0) {
            console.log('Global wardrobe empty, backfilling from scenes...');
            const sceneWardrobeMap = new Map<string, Set<string>>();
            
            scenes.forEach(scene => {
                // Check scene.wardrobe (from scene_details extraction)
                if (scene.wardrobe && scene.wardrobe.length > 0) {
                     scene.wardrobe.forEach(item => {
                         const charMatch = item.match(/^([^:]+):/);
                         const charName = charMatch ? charMatch[1].trim() : (scene.characters[0] || 'General');
                         const cleanItem = item.replace(/^[^:]+:/, '').trim();
                         
                         if (!sceneWardrobeMap.has(charName)) {
                             sceneWardrobeMap.set(charName, new Set());
                         }
                         sceneWardrobeMap.get(charName)?.add(cleanItem);
                     });
                }
            });
            
            const backfilled = Array.from(sceneWardrobeMap.entries()).map(([char, itemsSet]) => ({
                character: char,
                items: Array.from(itemsSet),
                changes: itemsSet.size
            }));
            
            console.log('BACKFILLED WARDROBE FROM SCENES:', JSON.stringify(backfilled));
            
            if (backfilled.length > 0) return backfilled;
        }

        // Ensure we always return an array, never undefined
        return globalWardrobe.length > 0 ? globalWardrobe : [];
      })(),
      vfx_requirements: (extracted.vfx_requirements || []).map((v: any) => ({
        type: v.type || '',
        complexity: v.complexity || 'medium',
        scenes: v.scenes || [],
        can_be_practical: v.can_be_practical || 'no'
      })),
      stunts_action: extracted.stunts_action || [],
      audio_sound: extracted.audio_sound || {
        dialogue_challenges: [],
        foley_requirements: [],
        adr_likely: false,
        special_sound_design: []
      },
      production_optimization: extracted.production_optimization || {
        cost_saving_suggestions: [],
        scenes_to_merge: [],
        reusable_assets: [],
        vfx_simplifications: []
      },
      statistics: {
        total_scenes: scenes.length,
        total_pages: scenes.reduce((sum, s) => sum + s.estimated_pages, 0),
        total_characters: extracted.characters?.length || 0,
        total_locations: extracted.locations?.length || 0,
        shooting_days_estimate: Math.ceil(scenes.reduce((sum, s) => sum + s.estimated_pages, 0) / 5)
      },
      script_type: scriptType
    };

    console.log('Comprehensive breakdown completed');

    // STEP 3: Translations (if requested)
    const translations: Record<string, string> = {};
    
    if (translateTo && translateTo.length > 0) {
      console.log(`Step 3: Translating to ${translateTo.length} languages...`);
      
      // Use NLLB via Replicate for African languages
      const REPLICATE_API_TOKEN = Deno.env.get('REPLICATE_API_TOKEN');
      if (REPLICATE_API_TOKEN) {
        const languageCodes: Record<string, string> = {
          'yoruba': 'yor_Latn',
          'igbo': 'ibo_Latn',
          'hausa': 'hau_Latn',
          'swahili': 'swh_Latn'
        };

        for (const lang of translateTo) {
          try {
            const targetCode = languageCodes[lang.toLowerCase()];
            if (!targetCode) continue;

            const translationRes = await fetch('https://api.replicate.com/v1/predictions', {
              method: 'POST',
              headers: {
                'Authorization': `Token ${REPLICATE_API_TOKEN}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                version: 'f8ba68d90719b6bdf29e2532e4e8dbd83c1d4185e2c3bb0e62cdcdf2ffbe4843',
                input: {
                  text: scriptText.substring(0, 5000), // Limit for translation
                  source_language: 'eng_Latn',
                  target_language: targetCode,
                  max_length: 2048
                }
              })
            });

            if (translationRes.ok) {
              const predData = await translationRes.json();
              translations[lang] = predData.id; // Store prediction ID
              
              // Store translation record
              await supabase.from('translations').insert({
                breakdown_id: jobId,
                language: lang,
                translated_text: `Translation queued: ${predData.id}`,
                file_path: null
              });
            }
          } catch (err) {
            console.error(`Translation failed for ${lang}:`, err);
          }
        }
      }
    }

    // Store breakdown in database
    await supabase.from('breakdowns').insert({
      user_id: userId,
      project_id: projectId || null,
      breakdown: breakdown,
      raw_text: scriptText,
      original_filename: 'script.txt',
      type: 'comprehensive'
    });

    // Update job with results
    await supabase.from('jobs').update({
      status: 'done',
      output_data: breakdown,
      completed_at: new Date().toISOString()
    }).eq('id', jobId);

    // Send notification
    await supabase.from('notifications').insert({
      user_id: userId,
      title: 'Script Breakdown Complete',
      message: `Analyzed ${breakdown.statistics.total_scenes} scenes with ${breakdown.statistics.total_characters} characters`,
      type: 'success'
    });

    console.log(`Job ${jobId} completed successfully`);

    return new Response(JSON.stringify({
      success: true,
      breakdown,
      translations,
      costs: {
        segmentation_estimate: '$0.05',
        breakdown_estimate: '$0.07',
        total_estimate: '$0.12'
      }
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('Script breakdown error:', error);
    
    // Try to update job as failed if we have a jobId
    if (jobId) {
      try {
        const supabase = createClient(
          Deno.env.get('SUPABASE_URL')!,
          Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
        );
        
        await supabase.from('jobs').update({
          status: 'failed',
          error_message: error instanceof Error ? error.message : String(error),
          completed_at: new Date().toISOString()
        }).eq('id', jobId);
      } catch (updateError) {
        console.error('Failed to update job status:', updateError);
      }
    }

    return new Response(JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
      details: 'Script breakdown processing failed'
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});
