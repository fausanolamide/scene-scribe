import { useCallback, useState } from 'react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { toast } from 'sonner';
import { Wand2, Loader2, Image as ImageIcon, Download, RefreshCw, Sparkles } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';

interface PredictionResponse {
  success?: boolean;
  status?: string;
  prediction_id?: string;
  image_urls?: string[];
  outputs?: any;
  error?: string;
  message?: string;
}

export function TextToImageGeneratorContent() {
  const [prompt, setPrompt] = useState('');
  const [size, setSize] = useState('1K');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [enhancePrompt, setEnhancePrompt] = useState(false);
  const [sequentialMode, setSequentialMode] = useState('disabled');
  const [maxImages, setMaxImages] = useState(1);
  const [generatedImages, setGeneratedImages] = useState<string[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [currentPredictionId, setCurrentPredictionId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');

  const samplePrompts = [
    'Cinematic portrait of a futuristic explorer in neon rain, 85mm lens, shallow depth of field',
    'Wide shot of a medieval village at dawn, soft mist, golden hour lighting',
    'A professional product photo of a smartwatch on granite, studio lighting, 8k',
    'Cozy interior with plants, natural light, hygge aesthetic, ultra-detailed',
    'An educational illustration showing the water cycle with labeled arrows and annotations',
    'A cyberpunk cityscape at night with flying cars and neon billboards',
  ];

  const aspectRatios = [
    { value: '1:1', label: '1:1 (Square)' },
    { value: '16:9', label: '16:9 (Landscape)' },
    { value: '9:16', label: '9:16 (Portrait)' },
    { value: '4:3', label: '4:3 (Classic)' },
    { value: '3:4', label: '3:4 (Portrait)' },
    { value: '21:9', label: '21:9 (Ultrawide)' },
  ];

  const sizes = [
    { value: '1K', label: '1K (1024px) - Fast' },
    { value: '2K', label: '2K (2048px) - Balanced' },
    { value: '4K', label: '4K (4096px) - High Quality' },
  ];

  const pollPrediction = useCallback(async (predictionId: string): Promise<PredictionResponse> => {
    const start = Date.now();
    const timeoutMs = 5 * 60 * 1000; // 5 minutes for higher resolution

    while (Date.now() - start < timeoutMs) {
      const { data, error } = await supabase.functions.invoke<PredictionResponse>('text-to-image', {
        body: { prediction_id: predictionId },
      });

      if (error) throw error;
      if (!data?.success) {
        throw new Error(data?.error || 'Generation failed');
      }

      if (data.status === 'succeeded') {
        return data;
      }

      if (data.status === 'failed' || data.status === 'canceled') {
        throw new Error(data.error || 'Generation failed');
      }

      await new Promise((r) => setTimeout(r, 3000));
    }

    throw new Error('Generation timed out. Please try again.');
  }, []);

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      toast.error('Please enter a prompt');
      return;
    }

    setIsGenerating(true);
    setStatusMessage('');
    setGeneratedImages([]);

    toast.loading('Generating images...', { id: 'image-generate' });

    try {
      // When multi-image mode is enabled, prepend the image count to help the model generate the right number
      const effectivePrompt = sequentialMode === 'auto' && maxImages > 1
        ? `Generate ${maxImages} different variations: ${prompt.trim()}`
        : prompt.trim();

      const { data, error } = await supabase.functions.invoke<PredictionResponse>('text-to-image', {
        body: {
          prompt: effectivePrompt,
          size,
          aspect_ratio: aspectRatio,
          enhance_prompt: enhancePrompt,
          sequential_image_generation: sequentialMode,
          max_images: sequentialMode === 'auto' ? maxImages : 1,
        },
      });

      if (error) throw error;
      if (!data?.success) {
        throw new Error(data?.error || 'Generation failed');
      }

      const predictionId = data.prediction_id as string | undefined;
      if (!predictionId) {
        throw new Error('Missing prediction id from server');
      }

      setCurrentPredictionId(predictionId);

      const finalData = data.status === 'succeeded' ? data : await pollPrediction(predictionId);
      const images = finalData?.image_urls || (Array.isArray(finalData?.outputs) ? finalData.outputs : []);

      if (!images || images.length === 0) {
        throw new Error('No images returned from the model');
      }

      setGeneratedImages(images);
      setStatusMessage('Images generated successfully');
      toast.success('Images ready!', { id: 'image-generate' });
    } catch (err: any) {
      console.error('Image generation error:', err);
      toast.error(err?.message || 'Failed to generate images', { id: 'image-generate' });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleReset = () => {
    setGeneratedImages([]);
    setCurrentPredictionId(null);
    setStatusMessage('');
  };

  const handleDownload = async (url: string, index: number) => {
    try {
      toast.loading('Downloading image...', { id: 'image-download' });
      
      const response = await fetch(url);
      if (!response.ok) throw new Error('Failed to fetch image');
      
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `generated-image-${index + 1}-${Date.now()}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      
      URL.revokeObjectURL(blobUrl);
      toast.success('Image downloaded!', { id: 'image-download' });
    } catch (err) {
      console.error('Download error:', err);
      toast.error('Failed to download image', { id: 'image-download' });
      // Fallback to opening in new tab
      window.open(url, '_blank');
    }
  };

  const handleSample = (text: string) => {
    setPrompt(text);
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white p-4 sm:p-6">
      <div className="max-w-6xl mx-auto">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl sm:text-4xl font-bold flex items-center gap-3 mb-2">
              <Wand2 className="h-8 w-8 sm:h-10 sm:w-10 text-[#00ff99]" />
              AI Image Generator
            </h1>
            <p className="text-gray-400">Create stunning images with AI</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            <Badge className="bg-purple-500/20 text-purple-400 border-purple-500/50 px-4 py-2">
              Up to 4K
            </Badge>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="bg-[#1a1a1a] border-[#00ff99]/20">
            <CardHeader>
              <CardTitle className="text-white">Prompt</CardTitle>
              <CardDescription>Describe the image you want to create</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Textarea
                placeholder="A hyperrealistic close-up photo of a cyberpunk cat with neon reflections"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={5}
                className="bg-black/30 border-[#00ff99]/20 text-white"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {samplePrompts.map((sample) => (
                  <Button
                    key={sample}
                    variant="outline"
                    size="sm"
                    className="justify-start border-[#00ff99]/30 text-white max-w-full overflow-hidden"
                    onClick={() => handleSample(sample)}
                  >
                    <RefreshCw className="h-4 w-4 mr-2 flex-shrink-0" />
                    <span className="truncate">{sample}</span>
                  </Button>
                ))}
              </div>

              {/* Size Selection */}
              <div className="space-y-2">
                <Label className="text-sm text-gray-300">Resolution</Label>
                <Select value={size} onValueChange={setSize}>
                  <SelectTrigger className="bg-black/30 border-[#00ff99]/20 text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sizes.map((s) => (
                      <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Aspect Ratio */}
              <div className="space-y-2">
                <Label className="text-sm text-gray-300">Aspect Ratio</Label>
                <Select value={aspectRatio} onValueChange={setAspectRatio}>
                  <SelectTrigger className="bg-black/30 border-[#00ff99]/20 text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {aspectRatios.map((ar) => (
                      <SelectItem key={ar.value} value={ar.value}>{ar.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Enhance Prompt */}
              <div className="flex items-center justify-between p-3 bg-black/20 rounded-lg">
                <div>
                  <Label className="text-sm text-white">Enhance Prompt</Label>
                  <p className="text-xs text-gray-500">AI improves your prompt for better results (slower)</p>
                </div>
                <Switch
                  checked={enhancePrompt}
                  onCheckedChange={setEnhancePrompt}
                />
              </div>

              {/* Sequential Mode */}
              <div className="space-y-2">
                <Label className="text-sm text-gray-300">Generation Mode</Label>
                <Select value={sequentialMode} onValueChange={setSequentialMode}>
                  <SelectTrigger className="bg-black/30 border-[#00ff99]/20 text-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="disabled">Single Image</SelectItem>
                    <SelectItem value="auto">Multiple Images (Auto)</SelectItem>
                  </SelectContent>
                </Select>
                {sequentialMode === 'auto' && (
                  <div className="space-y-1">
                    <Label className="text-xs text-gray-400">Max Images: {maxImages}</Label>
                    <input
                      type="range"
                      min="1"
                      max="15"
                      value={maxImages}
                      onChange={(e) => setMaxImages(Number(e.target.value))}
                      className="w-full"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <Button
                  onClick={handleGenerate}
                  disabled={isGenerating || !prompt.trim()}
                  className="h-12 bg-[#00ff99] text-black hover:bg-[#00ff99]/90 font-semibold"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                      Generating...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-5 w-5 mr-2" />
                      Generate
                    </>
                  )}
                </Button>

                <Button
                  onClick={handleReset}
                  variant="outline"
                  className="h-12 border-[#00ff99]/30 text-white"
                  disabled={isGenerating}
                >
                  <RefreshCw className="h-5 w-5 mr-2" />
                  Reset
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-[#1a1a1a] border-[#00ff99]/20">
            <CardHeader>
              <CardTitle className="text-white flex items-center justify-between">
                Results
                {currentPredictionId && (
                  <Badge variant="outline" className="border-[#00ff99]/40 text-[#00ff99]">
                    {currentPredictionId.slice(0, 12)}...
                  </Badge>
                )}
              </CardTitle>
              <CardDescription>Your AI-generated images</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {isGenerating && (
                <div className="flex items-center gap-3 text-gray-300 bg-black/30 border border-[#00ff99]/20 rounded-lg p-3">
                  <Loader2 className="h-5 w-5 animate-spin text-[#00ff99]" />
                  <div>
                    <p className="text-sm font-medium">Creating your images...</p>
                    <p className="text-xs text-gray-500">This may take 15-60 seconds depending on resolution</p>
                  </div>
                </div>
              )}

              {statusMessage && (
                <p className="text-xs text-gray-400">{statusMessage}</p>
              )}

              {generatedImages.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {generatedImages.map((url, idx) => (
                    <div
                      key={`${url}-${idx}`}
                      className="rounded-lg overflow-hidden border border-[#00ff99]/20 bg-black/30"
                    >
                      <img src={url} alt={`Generated ${idx + 1}`} className="w-full h-64 object-cover" />
                      <div className="flex items-center justify-between p-3">
                        <Badge variant="outline" className="border-[#00ff99]/30 text-[#00ff99]">
                          Image {idx + 1}
                        </Badge>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-[#00ff99]/30 text-white"
                          onClick={() => handleDownload(url, idx)}
                        >
                          <Download className="h-4 w-4 mr-1" />
                          Download
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-16 border border-dashed border-[#00ff99]/20 rounded-lg bg-black/20">
                  <ImageIcon className="h-12 w-12 mx-auto mb-4 text-[#00ff99]/50" />
                  <p className="text-gray-400 mb-2">No images yet</p>
                  <p className="text-sm text-gray-500">Enter a prompt and click Generate to create images</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function TextToImageGenerator() {
  return (
    <ProtectedRoute loadingText="Loading image generator...">
      <TextToImageGeneratorContent />
    </ProtectedRoute>
  );
}
