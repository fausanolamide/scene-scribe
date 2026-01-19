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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { toast } from 'sonner';
import { Wand2, Loader2, Image as ImageIcon, Download, RefreshCw } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';

const MIN_DIMENSION = 512;
const MAX_DIMENSION = 1344;
const DEFAULT_WIDTH = 1024;
const DEFAULT_HEIGHT = 1024;
const MAX_OUTPUTS = 4;

interface PredictionResponse {
  success?: boolean;
  status?: string;
  prediction_id?: string;
  image_urls?: string[];
  outputs?: any;
  error?: string;
  message?: string;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const parseNumber = (value: string, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export function MeshGeneratorContent() {
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [numOutputs, setNumOutputs] = useState(1);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [height, setHeight] = useState(DEFAULT_HEIGHT);
  const [guidance, setGuidance] = useState(3.5);
  const [safetyTolerance, setSafetyTolerance] = useState(2);
  const [seed, setSeed] = useState('');
  const [generatedImages, setGeneratedImages] = useState<string[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [currentPredictionId, setCurrentPredictionId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');

  const samplePrompts = [
    'Cinematic portrait of a futuristic explorer in neon rain, 85mm lens, shallow depth of field',
    'Wide shot of a medieval village at dawn, soft mist, golden hour lighting',
    'Product render of a smartwatch on granite, studio lighting, 8k, octane render',
    'Cozy interior with plants, natural light, hygge aesthetic, ultra-detailed',
  ];

  const pollPrediction = useCallback(async (predictionId: string): Promise<PredictionResponse> => {
    const start = Date.now();
    const timeoutMs = 4 * 60 * 1000;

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

      await new Promise((r) => setTimeout(r, 2500));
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

    toast.loading('Generating with FLUX 1.1 Pro...', { id: 'flux-generate' });

    try {
      const { data, error } = await supabase.functions.invoke<PredictionResponse>('text-to-image', {
        body: {
          prompt: prompt.trim(),
          negative_prompt: negativePrompt.trim() || undefined,
          width: clamp(width, MIN_DIMENSION, MAX_DIMENSION),
          height: clamp(height, MIN_DIMENSION, MAX_DIMENSION),
          num_outputs: clamp(Math.round(numOutputs), 1, MAX_OUTPUTS),
          guidance,
          safety_tolerance: safetyTolerance,
          seed: seed.trim() ? Number(seed) : undefined,
          output_format: 'png',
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
      setStatusMessage('Generated with FLUX.1.1 Pro via Replicate');
      toast.success('Images ready!', { id: 'flux-generate' });
    } catch (err: any) {
      console.error('Image generation error:', err);
      toast.error(err?.message || 'Failed to generate images', { id: 'flux-generate' });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleReset = () => {
    setGeneratedImages([]);
    setCurrentPredictionId(null);
    setStatusMessage('');
  };

  const handleDownload = (url: string) => {
    window.open(url, '_blank');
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
            <p className="text-gray-400">Text-to-image powered by FLUX 1.1 Pro on Replicate</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            <Badge className="bg-[#00ff99]/20 text-[#00ff99] border-[#00ff99]/50 px-4 py-2">
              FLUX 1.1 Pro
            </Badge>
            <Badge className="bg-purple-500/20 text-purple-400 border-purple-500/50 px-4 py-2">
              Text to Image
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

              <div className="space-y-2">
                <Label className="text-sm text-gray-300">Negative prompt (optional)</Label>
                <Textarea
                  placeholder="Things to avoid: low quality, blurry, distorted"
                  value={negativePrompt}
                  onChange={(e) => setNegativePrompt(e.target.value)}
                  rows={3}
                  className="bg-black/30 border-[#00ff99]/20 text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Label className="text-sm text-gray-300">Width (px)</Label>
                  <Input
                    type="number"
                    min={MIN_DIMENSION}
                    max={MAX_DIMENSION}
                    value={width}
                    onChange={(e) => setWidth(clamp(parseNumber(e.target.value, DEFAULT_WIDTH), MIN_DIMENSION, MAX_DIMENSION))}
                    className="bg-black/30 border-[#00ff99]/20 text-white"
                  />
                  <p className="text-xs text-gray-500">{MIN_DIMENSION}-{MAX_DIMENSION}</p>
                </div>
                <div className="space-y-1">
                  <Label className="text-sm text-gray-300">Height (px)</Label>
                  <Input
                    type="number"
                    min={MIN_DIMENSION}
                    max={MAX_DIMENSION}
                    value={height}
                    onChange={(e) => setHeight(clamp(parseNumber(e.target.value, DEFAULT_HEIGHT), MIN_DIMENSION, MAX_DIMENSION))}
                    className="bg-black/30 border-[#00ff99]/20 text-white"
                  />
                  <p className="text-xs text-gray-500">{MIN_DIMENSION}-{MAX_DIMENSION}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <Label className="text-sm text-gray-300">Outputs</Label>
                  <Input
                    type="number"
                    min={1}
                    max={MAX_OUTPUTS}
                    value={numOutputs}
                    onChange={(e) => setNumOutputs(clamp(parseNumber(e.target.value, 1), 1, MAX_OUTPUTS))}
                    className="bg-black/30 border-[#00ff99]/20 text-white"
                  />
                  <p className="text-xs text-gray-500">Up to {MAX_OUTPUTS} images</p>
                </div>
                <div className="space-y-1">
                  <Label className="text-sm text-gray-300">Guidance</Label>
                  <Input
                    type="number"
                    step={0.1}
                    value={guidance}
                    onChange={(e) => setGuidance(parseNumber(e.target.value, 3.5))}
                    className="bg-black/30 border-[#00ff99]/20 text-white"
                  />
                  <p className="text-xs text-gray-500">Higher = stronger prompt adherence</p>
                </div>
                <div className="space-y-1">
                  <Label className="text-sm text-gray-300">Safety tolerance</Label>
                  <Input
                    type="number"
                    min={1}
                    max={5}
                    value={safetyTolerance}
                    onChange={(e) => setSafetyTolerance(clamp(parseNumber(e.target.value, 2), 1, 5))}
                    className="bg-black/30 border-[#00ff99]/20 text-white"
                  />
                  <p className="text-xs text-gray-500">1 = strict, 5 = lenient</p>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-sm text-gray-300">Seed (optional)</Label>
                <Input
                  type="number"
                  placeholder="Random if empty"
                  value={seed}
                  onChange={(e) => setSeed(e.target.value)}
                  className="bg-black/30 border-[#00ff99]/20 text-white"
                />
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
                      <Wand2 className="h-5 w-5 mr-2" />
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
              <CardDescription>Generated images from FLUX 1.1 Pro</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {isGenerating && (
                <div className="flex items-center gap-3 text-gray-300 bg-black/30 border border-[#00ff99]/20 rounded-lg p-3">
                  <Loader2 className="h-5 w-5 animate-spin text-[#00ff99]" />
                  <div>
                    <p className="text-sm font-medium">Hang tight, creating your images...</p>
                    <p className="text-xs text-gray-500">This usually takes 10-30 seconds</p>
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
                          onClick={() => handleDownload(url)}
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

export default function MeshGenerator() {
  return (
    <ProtectedRoute loadingText="Loading image generator...">
      <MeshGeneratorContent />
    </ProtectedRoute>
  );
}
