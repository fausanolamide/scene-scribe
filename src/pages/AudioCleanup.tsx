import { useEffect, useState, useRef } from 'react';
import { Upload, Mic, Settings, Play, Pause, AudioLines, RefreshCw, Loader2, Download } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useFileUpload } from '@/hooks/useFileUpload';
import { useJobStatus } from '@/hooks/useJobStatus';
import { useTranslation } from 'react-i18next';

// Available AI models for speech enhancement
const MODELS = [
  { 
    value: 'mossformer2_se_48k', 
    label: 'MossFormer2 (48kHz)', 
    description: 'Best for speech enhancement at high quality (recommended)'
  },
  { 
    value: 'resemble_denoiser', 
    label: 'Resemble Denoiser', 
    description: 'Alternative denoiser, good for general audio cleanup'
  },
];

export function AudioCleanupContent() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [isProcessing, setIsProcessing] = useState(false);
  const [selectedModel, setSelectedModel] = useState('mossformer2_se_48k');
  const [isRecording, setIsRecording] = useState(false);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [recordedPreviewUrl, setRecordedPreviewUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentJobId, setCurrentJobId] = useState<string | null>(() => {
    return localStorage.getItem('audio-cleanup-job-id');
  });
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const recordedAudioRef = useRef<HTMLAudioElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  
  const { uploadFile } = useFileUpload();
  const { job: currentJob, isPolling } = useJobStatus(currentJobId);

  useEffect(() => {
    if (currentJobId) {
      localStorage.setItem('audio-cleanup-job-id', currentJobId);
    } else {
      localStorage.removeItem('audio-cleanup-job-id');
    }
  }, [currentJobId]);

  useEffect(() => {
    return () => {
      if (recordedPreviewUrl) {
        window.URL.revokeObjectURL(recordedPreviewUrl);
      }
    };
  }, [recordedPreviewUrl]);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      if (file.type.startsWith('audio/') || file.type.startsWith('video/')) {
        setAudioFile(file);
        toast.success('Audio file selected');
      } else {
        toast.error('Please select an audio or video file');
      }
    }
    event.target.value = '';
  };

  const pickSupportedRecorderMimeType = () => {
    const candidates = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/ogg'];
    for (const t of candidates) {
      if (typeof MediaRecorder !== 'undefined' && (MediaRecorder as any).isTypeSupported?.(t)) {
        return t;
      }
    }
    return '';
  };

  const startRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone recording is not supported in this browser');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickSupportedRecorderMimeType();
      const mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];

      mediaRecorder.ondataavailable = (event) => chunks.push(event.data);
      mediaRecorder.onstop = () => {
        const actualType = mimeType || 'audio/webm';
        const ext = actualType.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(chunks, { type: actualType });
        const file = new File([blob], `recording-${Date.now()}.${ext}`, { type: actualType });

        if (recordedPreviewUrl) window.URL.revokeObjectURL(recordedPreviewUrl);
        setRecordedPreviewUrl(window.URL.createObjectURL(blob));
        setAudioFile(file);
        stream.getTracks().forEach(track => track.stop());
      };

      mediaRecorderRef.current = mediaRecorder;
      mediaRecorder.start();
      setIsRecording(true);
      toast.success('Recording started');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to start recording';
      toast.error(message);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      toast.success('Recording stopped');
    }
  };

  const deleteRecording = (opts?: { silent?: boolean }) => {
    if (recordedAudioRef.current) recordedAudioRef.current.pause();
    if (recordedPreviewUrl) window.URL.revokeObjectURL(recordedPreviewUrl);
    setRecordedPreviewUrl(null);
    setAudioFile(null);
    if (!opts?.silent) toast.success('Recording deleted');
  };

  const retakeRecording = async () => {
    deleteRecording({ silent: true });
    await startRecording();
  };

  const processAudio = async () => {
    if (!audioFile) {
      toast.error('Please select or record an audio file first');
      return;
    }

    setIsProcessing(true);
    try {
      const audioUrl = await uploadFile(audioFile, 'audio-uploads');
      if (!audioUrl) throw new Error('Failed to upload audio file');

      const authToken = (await supabase.auth.getSession()).data.session?.access_token;
      const { data, error } = await supabase.functions.invoke('simple-audio-clean', {
        body: { audioUrl, projectId: null, model: selectedModel },
        headers: { Authorization: `Bearer ${authToken}` }
      });

      if (error) throw new Error(error.message || JSON.stringify(error));
      if (data?.error) throw new Error(data.error);

      if (data?.job_id) {
        setCurrentJobId(data.job_id);
        toast.success('Audio cleanup job queued! Processing in background...');
      } else {
        toast.error('Failed to create job');
      }
    } catch (error: any) {
      toast.error(`Processing failed: ${error.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const togglePlayback = () => {
    if (audioRef.current) {
      if (isPlaying) audioRef.current.pause();
      else audioRef.current.play();
      setIsPlaying(!isPlaying);
    }
  };

  const downloadProcessedAudio = async (url: string) => {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Failed to fetch audio');
      const blob = await response.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `cleaned-audio-${Date.now()}.wav`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
      toast.success('Download completed');
    } catch (error) {
      window.open(url, '_blank');
    }
  };

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div className="flex items-center gap-3 mb-6">
        <AudioLines className="h-8 w-8 text-primary" />
        <div>
          <h1 className="text-3xl font-bold">{t('audio_cleanup')}</h1>
          <p className="text-muted-foreground">{t('ai_audio_enhancement')}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Processing Panel */}
        <div className="lg:col-span-2 space-y-6">
          <Tabs defaultValue="upload" className="w-full">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="upload">Upload Audio</TabsTrigger>
              <TabsTrigger value="record">Record Live</TabsTrigger>
            </TabsList>

            <TabsContent value="upload" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Upload className="h-5 w-5" />
                    Upload Audio File
                  </CardTitle>
                  <CardDescription>
                    Upload your audio file for AI-powered cleanup and enhancement
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div 
                    className="border-2 border-dashed border-muted-foreground/25 rounded-lg p-8 text-center cursor-pointer hover:border-primary/50 transition-colors"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
                    <p className="text-lg font-medium mb-2">
                      {audioFile ? audioFile.name : 'Click to upload audio file'}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Supports MP3, WAV, FLAC, M4A, and more
                    </p>
                  </div>
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileUpload}
                    accept="audio/*,video/mp4,video/*"
                    className="hidden"
                  />
                  
                  {audioFile && (
                    <div className="p-4 bg-muted rounded-lg">
                      <p className="font-medium">{audioFile.name}</p>
                      <p className="text-sm text-muted-foreground">
                        Size: {(audioFile.size / 1024 / 1024).toFixed(2)} MB
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="record" className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Mic className="h-5 w-5" />
                    Live Audio Recording
                  </CardTitle>
                  <CardDescription>
                    Record audio directly from your microphone
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="text-center space-y-4">
                    <div className={`w-32 h-32 mx-auto rounded-full border-4 flex items-center justify-center ${
                      isRecording ? 'border-red-500 bg-red-50' : 'border-muted-foreground bg-muted'
                    }`}>
                      <Mic className={`h-12 w-12 ${isRecording ? 'text-red-500' : 'text-muted-foreground'}`} />
                    </div>
                    
                    <Button
                      onClick={isRecording ? stopRecording : startRecording}
                      variant={isRecording ? "destructive" : "default"}
                      size="lg"
                    >
                      {isRecording ? 'Stop Recording' : 'Start Recording'}
                    </Button>
                    
                    {isRecording && (
                      <Badge variant="destructive" className="animate-pulse">
                        Recording...
                      </Badge>
                    )}
                  </div>

                  {!isRecording && recordedPreviewUrl && audioFile && (
                    <div className="mt-6 p-4 bg-muted rounded-lg space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-medium truncate">Recorded: {audioFile.name}</p>
                          <p className="text-sm text-muted-foreground">
                            Size: {(audioFile.size / 1024 / 1024).toFixed(2)} MB
                          </p>
                        </div>
                        <Badge variant="secondary">Ready</Badge>
                      </div>

                      <audio ref={recordedAudioRef} src={recordedPreviewUrl} className="w-full" controls />

                      <div className="flex items-center gap-2">
                        <Button onClick={() => deleteRecording()} variant="outline" size="sm">Delete</Button>
                        <Button onClick={retakeRecording} variant="default" size="sm">Retake</Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>

          {/* Job Status Display */}
          {isPolling && currentJob && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                  Audio Cleanup
                </CardTitle>
              </CardHeader>
              <CardContent>
                {(() => {
                  const s = (currentJob.status || '').toLowerCase();
                  const phase = s === 'finishing' ? 'Finishing' :
                    s === 'running' || s === 'processing' ? 'Running' :
                    s === 'queued' || s === 'pending' ? 'Queued' : 'Working';
                  const progress = phase === 'Queued' ? 25 : phase === 'Running' ? 65 : phase === 'Finishing' ? 90 : 50;

                  return (
                    <div className="space-y-2">
                      <span className="text-sm font-medium">Step: {phase}</span>
                      <Progress value={progress} className="w-full" />
                    </div>
                  );
                })()}
              </CardContent>
            </Card>
          )}
          
          {/* Processing Results */}
          {currentJob?.status === 'done' && (
            <Card>
              <CardHeader>
                <CardTitle>Processing Complete</CardTitle>
                <CardDescription>Your audio has been successfully cleaned and enhanced</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {(currentJob.output_data as any)?.output_url && (
                  <>
                    <div className="flex items-center gap-4">
                      <Button onClick={togglePlayback} variant="outline" size="sm">
                        {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                        {isPlaying ? 'Pause' : 'Play'}
                      </Button>
                      <Button 
                        onClick={() => downloadProcessedAudio((currentJob.output_data as any).output_url)} 
                        size="sm" 
                        className="bg-green-600 hover:bg-green-700"
                      >
                        <Download className="h-4 w-4 mr-2" />
                        Download Cleaned Audio
                      </Button>
                      <Button onClick={() => { setCurrentJobId(null); setAudioFile(null); setIsPlaying(false); }} variant="outline" size="sm">
                        Reset
                      </Button>
                    </div>
                    <audio
                      ref={audioRef}
                      src={(currentJob.output_data as any).output_url}
                      onPlay={() => setIsPlaying(true)}
                      onPause={() => setIsPlaying(false)}
                      onEnded={() => setIsPlaying(false)}
                      className="w-full"
                      controls
                    />
                  </>
                )}
              </CardContent>
            </Card>
          )}
          
          {currentJob?.status === 'failed' && (
            <Card className="border-red-200 bg-red-50">
              <CardHeader>
                <CardTitle className="text-red-900">Processing Failed</CardTitle>
                <CardDescription className="text-red-700">
                  {(currentJob as any).error_message || 'Unknown error occurred'}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button onClick={() => setCurrentJobId(null)} variant="outline">Try Again</Button>
              </CardContent>
            </Card>
          )}
        </div>

        {/* AI Processing Controls */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Settings className="h-5 w-5" />
                AI Model Selection
              </CardTitle>
              <CardDescription>Choose the AI model for audio enhancement</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-3">
                <Label className="text-sm font-medium">Enhancement Model</Label>
                <Select value={selectedModel} onValueChange={setSelectedModel}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MODELS.map((model) => (
                      <SelectItem key={model.value} value={model.value}>
                        {model.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {MODELS.find(m => m.value === selectedModel)?.description}
                </p>
              </div>

              <Button 
                onClick={processAudio} 
                disabled={!audioFile || isProcessing}
                className="w-full"
                size="lg"
              >
                {isProcessing ? (
                  <>
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                    Processing...
                  </>
                ) : (
                  'Clean Audio'
                )}
              </Button>

              <div className="text-xs text-muted-foreground space-y-1">
                <p>• Costs 10 credits per audio cleanup</p>
                <p>• Supports WAV, MP3, M4A, and more</p>
                <p>• Processing time: 15-60 seconds</p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function AudioCleanup() {
  return (
    <ProtectedRoute loadingText="Loading audio studio...">
      <AudioCleanupContent />
    </ProtectedRoute>
  );
}