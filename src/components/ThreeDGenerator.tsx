import { useState, useCallback, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Box, Upload, Loader2, Download, RefreshCw, Image as ImageIcon, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

interface GenerationResult {
  model_url?: string;
  rendered_image?: string;
  pbr_model_url?: string;
}

export function ThreeDGeneratorContent() {
  const { user } = useAuth();
  const [imageUrl, setImageUrl] = useState('');
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');
  const [result, setResult] = useState<GenerationResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const uploadImage = useCallback(async (file: File) => {
    setIsUploading(true);
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `3d-input-${Date.now()}.${fileExt}`;
      const filePath = `${user?.id}/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('vfx-assets')
        .upload(filePath, file, { upsert: true });

      if (uploadError) throw uploadError;

      // Create signed URL for external API access
      const { data: signedData, error: signError } = await supabase.storage
        .from('vfx-assets')
        .createSignedUrl(filePath, 60 * 60 * 24); // 24 hours

      if (signError) throw signError;
      
      setImageUrl(signedData.signedUrl);
      setImagePreview(URL.createObjectURL(file));
      toast.success('Image uploaded successfully');
    } catch (error: any) {
      console.error('Upload error:', error);
      toast.error(error.message || 'Failed to upload image');
    } finally {
      setIsUploading(false);
    }
  }, [user]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (!file.type.startsWith('image/')) {
        toast.error('Please select an image file');
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        toast.error('Image must be less than 10MB');
        return;
      }
      uploadImage(file);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      uploadImage(file);
    }
  };

  const pollTask = useCallback(async (taskId: string): Promise<GenerationResult> => {
    const maxAttempts = 120; // 10 minutes max (5s intervals)
    let attempts = 0;

    while (attempts < maxAttempts) {
      const { data, error } = await supabase.functions.invoke('tripo3d-generate', {
        body: { action: 'poll', task_id: taskId },
      });

      if (error) {
        console.error('Poll error:', error);
        throw new Error(`Polling failed: ${error.message}`);
      }
      
      if (!data?.success) {
        console.error('Poll failed:', data);
        throw new Error(data?.error || 'Failed to poll task status');
      }

      const progressValue = data.progress || 0;
      setProgress(progressValue);
      
      // More user-friendly status messages
      const statusText = data.status === 'running' ? 'Processing' : 
                        data.status === 'queued' ? 'Queued' : 
                        data.status === 'success' ? 'Complete' : data.status;
      setStatusMessage(`${statusText}... (${progressValue}%)`);

      if (data.status === 'success' && data.output) {
        return {
          model_url: data.output.model,
          rendered_image: data.output.rendered_image,
          pbr_model_url: data.output.pbr_model,
        };
      }

      if (data.status === 'failed') {
        const failReason = data.output?.error || data.error || 'Unknown error during 3D generation';
        const errorCode = data.output?.error_code;
        console.error('3D generation failed:', data);
        // Include error code in the message for debugging
        const fullError = errorCode ? `${failReason} (Error code: ${errorCode})` : failReason;
        throw new Error(fullError);
      }

      await new Promise(resolve => setTimeout(resolve, 5000));
      attempts++;
    }

    throw new Error('Generation timed out after 10 minutes. Please try again.');
  }, []);

  const handleGenerate = async () => {
    if (!imageUrl) {
      toast.error('Please upload an image first');
      return;
    }

    setIsGenerating(true);
    setProgress(0);
    setResult(null);
    setStatusMessage('Starting 3D generation...');

    try {
      const { data, error } = await supabase.functions.invoke('tripo3d-generate', {
        body: { action: 'generate', image_url: imageUrl },
      });

      // Handle specific error responses from the edge function
      if (data?.error) {
        let errorMessage = data.error;
        
        // Check for specific error codes
        if (data.error_code === 'TRIPO_NO_CREDITS') {
          errorMessage = '3D generation service temporarily unavailable. Your credits have been refunded.';
          toast.error(errorMessage, { duration: 6000 });
        } else if (data.error_code === 'TRIPO_INVALID_IMAGE') {
          toast.error('Invalid image format. Please try a different image (PNG, JPG, WebP).', { duration: 5000 });
        } else if (data.error_code === 'TRIPO_IMAGE_DOWNLOAD_FAILED') {
          toast.error('Image upload issue. Please try uploading again.', { duration: 5000 });
        } else if (data.credits_refunded) {
          toast.error(`${errorMessage} Your credits have been refunded.`, { duration: 5000 });
        } else {
          toast.error(errorMessage);
        }
        setStatusMessage('');
        setIsGenerating(false);
        return;
      }

      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || 'Failed to start generation');

      toast.success(`Generation started. ${data.credits_deducted} credits used.`);
      setStatusMessage('Processing your image... This may take a few minutes.');

      const generationResult = await pollTask(data.task_id);
      setResult(generationResult);
      setProgress(100);
      setStatusMessage('3D model generated successfully!');
      toast.success('3D model ready!');
    } catch (error: any) {
      console.error('Generation error:', error);
      const errorMsg = error.message || 'Failed to generate 3D model';
      toast.error(errorMsg);
      setStatusMessage('Generation failed. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleReset = () => {
    setImageUrl('');
    setImagePreview(null);
    setResult(null);
    setProgress(0);
    setStatusMessage('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDownload = (url: string, filename: string) => {
    window.open(url, '_blank');
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Box className="h-5 w-5" />
            Image to 3D Generator
          </CardTitle>
          <CardDescription>
            Upload an image to generate a 3D model for Maya, Blender, and Unreal Engine
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <Badge variant="outline" className="text-primary border-primary">
              20 Credits per model
            </Badge>
          </div>

          {/* Image Upload Area */}
          {!imagePreview ? (
            <div
              className="border-2 border-dashed border-muted-foreground/30 rounded-lg p-8 text-center cursor-pointer hover:border-primary/50 transition-colors"
              onClick={() => fileInputRef.current?.click()}
              onDrop={handleDrop}
              onDragOver={(e) => e.preventDefault()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleFileSelect}
              />
              {isUploading ? (
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="h-10 w-10 animate-spin text-primary" />
                  <p className="text-sm text-muted-foreground">Uploading...</p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <Upload className="h-10 w-10 text-muted-foreground" />
                  <p className="text-muted-foreground">
                    Drop an image here or click to upload
                  </p>
                  <p className="text-xs text-muted-foreground">
                    PNG, JPG up to 10MB
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="relative">
              <img
                src={imagePreview}
                alt="Input"
                className="w-full max-h-64 object-contain rounded-lg border"
              />
              <Button
                variant="destructive"
                size="icon"
                className="absolute top-2 right-2"
                onClick={handleReset}
                disabled={isGenerating}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          )}

          {/* Progress */}
          {isGenerating && (
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span>{statusMessage}</span>
                <span>{progress}%</span>
              </div>
              <Progress value={progress} />
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex gap-3">
            <Button
              onClick={handleGenerate}
              disabled={!imageUrl || isGenerating || isUploading}
              className="flex-1"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <Box className="h-4 w-4 mr-2" />
                  Generate 3D Model
                </>
              )}
            </Button>
            <Button
              variant="outline"
              onClick={handleReset}
              disabled={isGenerating}
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              Reset
            </Button>
          </div>

          {statusMessage && !isGenerating && (
            <p className="text-sm text-muted-foreground text-center">{statusMessage}</p>
          )}
        </CardContent>
      </Card>

      {/* Results Card */}
      {result && (
        <Card>
          <CardHeader>
            <CardTitle>Generated 3D Model</CardTitle>
            <CardDescription>Download your model in different formats</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {result.rendered_image && (
              <div className="rounded-lg overflow-hidden border">
                <img
                  src={result.rendered_image}
                  alt="3D Model Preview"
                  className="w-full max-h-64 object-contain"
                />
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              {result.model_url && (
                <Button
                  variant="outline"
                  onClick={() => handleDownload(result.model_url!, 'model.glb')}
                >
                  <Download className="h-4 w-4 mr-2" />
                  Download GLB
                </Button>
              )}
              {result.pbr_model_url && (
                <Button
                  variant="outline"
                  onClick={() => handleDownload(result.pbr_model_url!, 'model-pbr.glb')}
                >
                  <Download className="h-4 w-4 mr-2" />
                  Download PBR Model
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
