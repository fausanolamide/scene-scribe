import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { JobStatusBadge, JobStatusDot, type JobStatus } from '@/components/JobStatusBadge';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { RefreshCw, Clock, CheckCircle, XCircle, Loader2, Download, Play, Eye } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { formatDistanceToNow } from 'date-fns';

interface Job {
  id: string;
  type: string;
  status: JobStatus;
  input_data: any;
  output_data: any;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
  processing_time_ms: number | null;
  project_id: string | null;
}

function JobsContent() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('all');
  const [isProcessing, setIsProcessing] = useState(false);

  // Fetch user's jobs
  const { data: jobs = [], isLoading, refetch } = useQuery({
    queryKey: ['user-jobs', user?.id],
    queryFn: async () => {
      if (!user?.id) return [];
      const { data, error } = await supabase
        .from('jobs')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50);
      
      if (error) throw error;
      return data as Job[];
    },
    enabled: !!user?.id,
    refetchInterval: 5000 // Poll every 5 seconds for updates
  });

  // Real-time subscription for job updates
  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel('job-updates')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'jobs',
          filter: `user_id=eq.${user.id}`
        },
        (payload) => {
          console.log('Job update received:', payload);
          queryClient.invalidateQueries({ queryKey: ['user-jobs', user.id] });
          
          if (payload.eventType === 'UPDATE' && (payload.new as any).status === 'done') {
            toast.success(`Job ${(payload.new as any).type} completed!`);
          } else if (payload.eventType === 'UPDATE' && (payload.new as any).status === 'failed') {
            toast.error(`Job ${(payload.new as any).type} failed`);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, queryClient]);

  // Trigger job processing
  const handleProcessJobs = async () => {
    setIsProcessing(true);
    try {
      const { data, error } = await supabase.functions.invoke('trigger-jobs');
      if (error) throw error;
      
      toast.success(`Processed ${data.processed} jobs successfully`);
      refetch();
    } catch (error: any) {
      toast.error(`Failed to process jobs: ${error.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // Retry failed job
  const handleRetryJob = async (jobId: string) => {
    try {
      await supabase
        .from('jobs')
        .update({ 
          status: 'pending', 
          error_message: null,
          updated_at: new Date().toISOString()
        })
        .eq('id', jobId);
      
      toast.success('Job queued for retry');
      refetch();
    } catch (error: any) {
      toast.error(`Failed to retry job: ${error.message}`);
    }
  };

  // Filter jobs by status
  const filteredJobs = jobs.filter(job => {
    if (activeTab === 'all') return true;
    if (activeTab === 'active') return ['pending', 'processing', 'running'].includes(job.status);
    if (activeTab === 'completed') return job.status === 'done';
    if (activeTab === 'failed') return job.status === 'failed';
    return true;
  });

  // Stats
  const stats = {
    total: jobs.length,
    pending: jobs.filter(j => j.status === 'pending').length,
    processing: jobs.filter(j => ['processing', 'running'].includes(j.status)).length,
    completed: jobs.filter(j => j.status === 'done').length,
    failed: jobs.filter(j => j.status === 'failed').length
  };

  return (
    <div className="container mx-auto py-8 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Jobs</h1>
          <p className="text-muted-foreground">Track your processing jobs and their status</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isLoading}
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            onClick={handleProcessJobs}
            disabled={isProcessing || stats.pending === 0}
          >
            {isProcessing ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Processing...
              </>
            ) : (
              <>
                <RefreshCw className="h-4 w-4 mr-2" />
                Process Pending ({stats.pending})
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card>
          <CardContent className="pt-4">
            <div className="text-2xl font-bold">{stats.total}</div>
            <div className="text-sm text-muted-foreground">Total Jobs</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 flex items-center gap-3">
            <Clock className="h-5 w-5 text-orange-500" />
            <div>
              <div className="text-2xl font-bold">{stats.pending}</div>
              <div className="text-sm text-muted-foreground">Pending</div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 flex items-center gap-3">
            <Loader2 className="h-5 w-5 text-blue-500 animate-spin" />
            <div>
              <div className="text-2xl font-bold">{stats.processing}</div>
              <div className="text-sm text-muted-foreground">Processing</div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 flex items-center gap-3">
            <CheckCircle className="h-5 w-5 text-green-500" />
            <div>
              <div className="text-2xl font-bold">{stats.completed}</div>
              <div className="text-sm text-muted-foreground">Completed</div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4 flex items-center gap-3">
            <XCircle className="h-5 w-5 text-red-500" />
            <div>
              <div className="text-2xl font-bold">{stats.failed}</div>
              <div className="text-sm text-muted-foreground">Failed</div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Jobs List */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="all">All ({stats.total})</TabsTrigger>
          <TabsTrigger value="active">
            Active ({stats.pending + stats.processing})
          </TabsTrigger>
          <TabsTrigger value="completed">Completed ({stats.completed})</TabsTrigger>
          <TabsTrigger value="failed">Failed ({stats.failed})</TabsTrigger>
        </TabsList>

        <TabsContent value={activeTab} className="mt-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : filteredJobs.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center">
                <p className="text-muted-foreground">No jobs found</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredJobs.map((job) => (
                <Card key={job.id}>
                  <CardContent className="py-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <JobStatusDot status={job.status} />
                        <div>
                          <div className="font-medium capitalize">
                            {job.type.replace(/-/g, ' ').replace(/_/g, ' ')}
                          </div>
                          <div className="text-sm text-muted-foreground">
                            {formatDistanceToNow(new Date(job.created_at), { addSuffix: true })}
                            {job.processing_time_ms && (
                              <span className="ml-2">
                                • {Math.round(job.processing_time_ms / 1000)}s
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      
                      <div className="flex items-center gap-3">
                        <JobStatusBadge 
                          status={job.status} 
                          size="sm"
                          onRetry={job.status === 'failed' ? () => handleRetryJob(job.id) : undefined}
                        />
                      </div>
                    </div>
                    
                    {job.error_message && (
                      <div className="mt-3 p-2 bg-red-50 dark:bg-red-950/20 rounded text-sm text-red-600">
                        {job.error_message}
                      </div>
                    )}
                    
                    {/* Output Display */}
                    {job.status === 'done' && job.output_data?.output_url && (
                      <div className="mt-3 p-3 bg-green-50 dark:bg-green-950/20 rounded border border-green-200 dark:border-green-800">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <CheckCircle className="h-4 w-4 text-green-600" />
                            <span className="text-sm font-medium text-green-900 dark:text-green-100">Output Ready</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {(job.type === 'audio-clean' || job.type.includes('audio')) && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  const audio = new Audio(job.output_data.output_url);
                                  audio.play().catch(err => toast.error('Failed to play audio'));
                                }}
                              >
                                <Play className="h-3 w-3 mr-1" />
                                Play
                              </Button>
                            )}
                            {(job.type.includes('video') || job.type === 'roto' || job.type === 'color-grade') && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => window.open(job.output_data.output_url, '_blank')}
                              >
                                <Eye className="h-3 w-3 mr-1" />
                                View
                              </Button>
                            )}
                            <Button
                              variant="default"
                              size="sm"
                              onClick={async () => {
                                try {
                                  const response = await fetch(job.output_data.output_url);
                                  const blob = await response.blob();
                                  const url = window.URL.createObjectURL(blob);
                                  const a = document.createElement('a');
                                  a.href = url;
                                  a.download = `${job.type}-${job.id.slice(0, 8)}.${job.type === 'audio-clean' ? 'wav' : 'mp4'}`;
                                  document.body.appendChild(a);
                                  a.click();
                                  document.body.removeChild(a);
                                  window.URL.revokeObjectURL(url);
                                  toast.success('Download started');
                                } catch (err) {
                                  window.open(job.output_data.output_url, '_blank');
                                }
                              }}
                            >
                              <Download className="h-3 w-3 mr-1" />
                              Download
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function Jobs() {
  return (
    <ProtectedRoute loadingText="Loading your jobs...">
      <JobsContent />
    </ProtectedRoute>
  );
}
