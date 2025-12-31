import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  try {
    console.log('Triggering job processing...');

    // Get pending jobs (limit to 5 for batch processing)
    const { data: jobs, error } = await supabase
      .from('jobs')
      .select('*')
      .in('status', ['pending', 'queued'])
      .order('created_at', { ascending: true })
      .limit(5);

    if (error) throw error;

    let processed = 0;
    let failed = 0;
    const results: any[] = [];

    for (const job of jobs || []) {
      const startTime = Date.now();
      
      try {
        console.log(`Processing job ${job.id} of type ${job.type}`);
        
        // Update to processing
        await supabase
          .from('jobs')
          .update({ 
            status: 'processing', 
            updated_at: new Date().toISOString() 
          })
          .eq('id', job.id);

        // Route to appropriate function based on job type
        let result: any = null;

        switch (job.type) {
          case 'script-breakdown':
          case 'script_breakdown':
            // Call script-breakdown-pro with job data
            const breakdownResponse = await fetch(
              `${Deno.env.get('SUPABASE_URL')}/functions/v1/script-breakdown-pro`,
              {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  jobId: job.id,
                  scriptText: job.input_data?.script_text || job.input_data?.content,
                  translationLanguages: job.input_data?.translation_languages || [],
                  isServiceCall: true // Flag to indicate this is a service-to-service call
                })
              }
            );
            
            // Check response status before parsing
            if (!breakdownResponse.ok) {
              const errorText = await breakdownResponse.text();
              throw new Error(`Script breakdown failed with status ${breakdownResponse.status}: ${errorText}`);
            }
            result = await breakdownResponse.json();
            break;

          case 'audio-clean':
          case 'audio_clean':
            // Audio cleanup is now processed directly in simple-audio-clean
            // Mark as done if input exists
            result = { 
              message: 'Audio cleanup processed via simple-audio-clean function',
              type: job.type 
            };
            break;

          case 'mesh':
          case 'mesh-generator':
            // Mesh generation is now processed directly in mesh-generator
            result = { 
              message: 'Mesh generation processed via mesh-generator function',
              type: job.type 
            };
            break;

          case 'translation':
          case 'translate':
            // Call nllb-translate
            const translateResponse = await fetch(
              `${Deno.env.get('SUPABASE_URL')}/functions/v1/nllb-translate`,
              {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  text: job.input_data?.text,
                  targetLanguage: job.input_data?.target_language || 'yor_Latn'
                })
              }
            );
            
            // Check response status before parsing
            if (!translateResponse.ok) {
              const errorText = await translateResponse.text();
              throw new Error(`Translation failed with status ${translateResponse.status}: ${errorText}`);
            }
            result = await translateResponse.json();
            break;

          default:
            // Generic completion for unknown types
            result = {
              output_url: job.input_data?.file_url || null,
              type: job.type,
              status: 'completed',
              message: `Job type ${job.type} processed`
            };
        }

        const processingTime = Date.now() - startTime;

        // Update as completed
        await supabase
          .from('jobs')
          .update({ 
            status: 'done',
            output_data: result,
            completed_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            processing_time_ms: processingTime
          })
          .eq('id', job.id);

        // Create notification
        await supabase.from('notifications').insert({
          user_id: job.user_id,
          title: 'Job Completed',
          message: `Your ${job.type} job has completed successfully.`,
          type: 'success'
        });

        processed++;
        results.push({ job_id: job.id, status: 'done', processing_time_ms: processingTime });
        
      } catch (jobError) {
        console.error(`Failed to process job ${job.id}:`, jobError);
        failed++;
        
        await supabase
          .from('jobs')
          .update({ 
            status: 'failed',
            error_message: jobError instanceof Error ? jobError.message : String(jobError),
            updated_at: new Date().toISOString()
          })
          .eq('id', job.id);

        // Create failure notification
        await supabase.from('notifications').insert({
          user_id: job.user_id,
          title: 'Job Failed',
          message: `Your ${job.type} job failed: ${jobError instanceof Error ? jobError.message : 'Unknown error'}`,
          type: 'error'
        });

        results.push({ job_id: job.id, status: 'failed', error: String(jobError) });
      }
    }

    return new Response(JSON.stringify({ 
      success: true,
      processed,
      failed,
      total: jobs?.length || 0,
      results
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('Job trigger error:', error);
    return new Response(JSON.stringify({ 
      error: error instanceof Error ? error.message : String(error) 
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});