import { useState, Suspense, useEffect } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Center, useGLTF } from '@react-three/drei';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { Box, Download, Save, Trash2, Loader2, Image as ImageIcon, Database, Coins, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';

const CREDIT_COST = 25;

// Component to load and display GLB models
function Model({ url }: { url: string }) {
  const { scene } = useGLTF(url);
  return <primitive object={scene} />;
}

// Placeholder mesh when no model is loaded
function PlaceholderMesh() {
  return (
    <mesh>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#00ff99" wireframe />
    </mesh>
  );
}

interface GeneratedModel {
  id: string;
  model_url: string;
  source_image: string;
  preview_only: boolean;
  created_at: string;
  prompt?: string;
  prediction_id?: string;
  outputs?: {
    model_file?: string | null;
    color_video?: string | null;
    gaussian_ply?: string | null;
    normal_video?: string | null;
    combined_video?: string | null;
    no_background_images?: string[] | null;
  };
}

function MeshGeneratorContent() {
  const { user } = useAuth();
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>('');
  const [imageUrl, setImageUrl] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [currentModel, setCurrentModel] = useState<GeneratedModel | null>(null);
  const [savedModels, setSavedModels] = useState<GeneratedModel[]>([]);
  const [activeTab, setActiveTab] = useState('image-to-3d');
  const [credits, setCredits] = useState<number>(0);

  const pollPrediction = async (args: {
    jobId: string;
    predictionId: string;
    previewOnly: boolean;
  }): Promise<any> => {
    const start = Date.now();
    const timeoutMs = 4 * 60 * 1000; // 4 minutes
    const pollIntervalMs = 3000;

    while (Date.now() - start < timeoutMs) {
      const { data, error } = await supabase.functions.invoke('mesh-generator', {
        body: {
          job_id: args.jobId,
          prediction_id: args.predictionId,
          preview_only: args.previewOnly,
        },
      });

      if (error) throw error;

      if (!data?.success) {
        throw new Error(data?.error || 'Generation failed');
      }

      if (data.status === 'succeeded' || data.status === 'failed') {
        return data;
      }

      await new Promise((r) => setTimeout(r, pollIntervalMs));
    }

    throw new Error('Generation is taking too long. Please try again in a moment.');
  };

  // Load user credits
  useEffect(() => {
    if (user) {
      loadCredits();
      loadSavedModels();
    }
  }, [user]);

  const loadCredits = async () => {
    if (!user) return;
    const { data } = await supabase
      .from('profiles')
      .select('credits_remaining')
      .eq('id', user.id)
      .single();
    if (data) {
      setCredits(data.credits_remaining);
    }
  };

  const loadSavedModels = async () => {
    if (!user) return;
    const { data } = await supabase
      .from('user_assets')
      .select('*')
      .eq('user_id', user.id)
      .eq('file_type', 'mesh')
      .order('created_at', { ascending: false });
    
    if (data) {
      setSavedModels(data.map(asset => ({
        id: asset.id,
        model_url: asset.file_url,
        source_image: (() => {
          const metadata: any = asset.metadata && typeof asset.metadata === 'object' ? asset.metadata : {};
          if (typeof metadata.source_image === 'string') return metadata.source_image;
          if (Array.isArray(metadata.source_images) && typeof metadata.source_images[0] === 'string') return metadata.source_images[0];
          return '';
        })(),
        preview_only: false,
        created_at: asset.created_at,
        prompt: (() => {
          const metadata: any = asset.metadata && typeof asset.metadata === 'object' ? asset.metadata : {};
          return typeof metadata.prompt === 'string' ? metadata.prompt : undefined;
        })()
      })));
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImageFile(file);
    
    // Create preview
    const reader = new FileReader();
    reader.onloadend = () => {
      setImagePreview(reader.result as string);
    };
    reader.readAsDataURL(file);

    // Upload to Supabase storage for URL
    toast.loading('Uploading image...', { id: 'upload' });
    
    try {
      const fileName = `mesh_input_${Date.now()}_${file.name}`;
      const { data, error } = await supabase.storage
        .from('vfx-assets')
        .upload(`${user?.id}/${fileName}`, file);

      if (error) throw error;

      // Use signed URL since bucket is private (1 hour expiry)
      const { data: urlData, error: signError } = await supabase.storage
        .from('vfx-assets')
        .createSignedUrl(data.path, 3600);

      if (signError) throw signError;

      setImageUrl(urlData.signedUrl);
      toast.success('Image uploaded!', { id: 'upload' });
    } catch (error: any) {
      console.error('Upload error:', error);
      toast.error(`Failed to upload image: ${error.message}`, { id: 'upload' });
    }
  };

  const handleGeneratePreview = async () => {
    if (!imageUrl) {
      toast.error('Please upload an image first');
      return;
    }

    setIsGenerating(true);
    toast.loading('Generating 3D preview (this may take 1-3 minutes)...', { id: 'generating' });

    try {
      const { data, error } = await supabase.functions.invoke('mesh-generator', {
        body: {
          images: [imageUrl],
          preview_only: true,
          generate_model: true,
          generate_color: true,
        },
      });

      if (error) throw error;

      if (!data?.success) {
        throw new Error(data?.error || 'Generation failed');
      }

      const jobId = data.job_id as string | undefined;
      const predictionId = data.prediction_id as string | undefined;
      if (!jobId || !predictionId) {
        throw new Error('Missing job_id or prediction_id from generator');
      }

      const finalData = data.status === 'succeeded'
        ? data
        : await pollPrediction({
            jobId,
            predictionId,
            previewOnly: true,
          });

      if (finalData?.success && finalData?.model_url) {
        setCurrentModel({
          id: finalData.job_id,
          prediction_id: finalData.prediction_id,
          model_url: finalData.model_url,
          outputs: finalData.outputs,
          source_image: imageUrl,
          preview_only: true,
          created_at: new Date().toISOString(),
        });
        toast.success('3D preview generated! View it in the preview panel.', { id: 'generating' });
      } else {
        throw new Error(finalData?.error || 'Generation failed');
      }
    } catch (error: any) {
      console.error('Generation error:', error);
      toast.error(error.message || 'Failed to generate 3D model', { id: 'generating' });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveToLibrary = async () => {
    if (!imageUrl) {
      toast.error('Please upload an image first');
      return;
    }

    if (credits < CREDIT_COST) {
      toast.error(`Insufficient credits. Need ${CREDIT_COST} credits.`);
      return;
    }

    setIsSaving(true);
    toast.loading('Generating and saving to library (this may take 1-3 minutes)...', { id: 'saving' });

    try {
      const { data, error } = await supabase.functions.invoke('mesh-generator', {
        body: {
          images: [imageUrl],
          preview_only: false,
          generate_model: true,
          generate_color: true,
        },
      });

      if (error) throw error;

      if (!data?.success) {
        throw new Error(data?.error || 'Save failed');
      }

      const jobId = data.job_id as string | undefined;
      const predictionId = data.prediction_id as string | undefined;
      if (!jobId || !predictionId) {
        throw new Error('Missing job_id or prediction_id from generator');
      }

      const finalData = data.status === 'succeeded'
        ? data
        : await pollPrediction({
            jobId,
            predictionId,
            previewOnly: false,
          });

      if (finalData?.success && finalData?.model_url) {
        setCurrentModel({
          id: finalData.job_id,
          prediction_id: finalData.prediction_id,
          model_url: finalData.model_url,
          outputs: finalData.outputs,
          source_image: imageUrl,
          preview_only: false,
          created_at: new Date().toISOString(),
        });

        await loadCredits();
        await loadSavedModels();

        toast.success('3D model saved to library!', { id: 'saving' });
      } else {
        throw new Error(finalData?.error || 'Save failed');
      }
    } catch (error: any) {
      console.error('Save error:', error);
      toast.error(error.message || 'Failed to save 3D model', { id: 'saving' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownload = () => {
    if (!currentModel || currentModel.preview_only) {
      toast.error('Save to library first to enable download');
      return;
    }
    
    window.open(currentModel.model_url, '_blank');
    toast.success('Download started!');
  };

  const handleClear = () => {
    setCurrentModel(null);
    setImageFile(null);
    setImagePreview('');
    setImageUrl('');
  };

  const handleDeleteModel = async (id: string) => {
    const { error } = await supabase
      .from('user_assets')
      .delete()
      .eq('id', id);
    
    if (!error) {
      setSavedModels(prev => prev.filter(m => m.id !== id));
      toast.success('Model deleted');
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white p-4 sm:p-6">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl sm:text-4xl font-bold flex items-center gap-3 mb-2">
              <Box className="h-8 w-8 sm:h-10 sm:w-10 text-[#00ff99]" />
              AI 3D Generator
            </h1>
            <p className="text-gray-400">Transform images into high-quality 3D assets</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            <Badge className="bg-[#00ff99]/20 text-[#00ff99] border-[#00ff99]/50 px-4 py-2">
              <Coins className="h-4 w-4 mr-2" />
              {credits} Credits
            </Badge>
            <Badge className="bg-purple-500/20 text-purple-400 border-purple-500/50 px-4 py-2">
              BETA
            </Badge>
          </div>
        </div>

        {/* Pricing Info */}
        <Card className="bg-[#1a1a1a] border-[#00ff99]/20 mb-6">
          <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="border-green-500 text-green-400">FREE</Badge>
                <span className="text-sm">Preview Generation</span>
              </div>
              <div className="hidden sm:block text-gray-500">|</div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="border-yellow-500 text-yellow-400">25 Credits</Badge>
                <span className="text-sm">Save to Library & Download</span>
              </div>
            </div>
            <span className="text-xs text-gray-500">Powered by Hunyuan 3D</span>
          </CardContent>
        </Card>

        {/* Main Content */}
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid w-full grid-cols-2 bg-[#1a1a1a] border border-[#00ff99]/20 mb-6">
            <TabsTrigger 
              value="image-to-3d"
              className="data-[state=active]:bg-[#00ff99] data-[state=active]:text-black"
            >
              <ImageIcon className="h-4 w-4 mr-2" />
              Image to 3D
            </TabsTrigger>
            <TabsTrigger 
              value="my-library"
              className="data-[state=active]:bg-[#00ff99] data-[state=active]:text-black"
            >
              <Database className="h-4 w-4 mr-2" />
              My Library ({savedModels.length})
            </TabsTrigger>
          </TabsList>

          {/* Image to 3D Tab */}
          <TabsContent value="image-to-3d">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Upload Panel */}
              <Card className="bg-[#1a1a1a] border-[#00ff99]/20">
                <CardHeader>
                  <CardTitle className="text-white">Upload Image</CardTitle>
                  <CardDescription>Upload a clear image of an object to convert to 3D</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="border-2 border-dashed border-[#00ff99]/30 rounded-lg p-8 text-center">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/jpg,image/webp"
                      onChange={handleImageUpload}
                      className="hidden"
                      id="image-upload"
                    />
                    <label htmlFor="image-upload" className="cursor-pointer">
                      {imagePreview ? (
                        <img src={imagePreview} alt="Preview" className="max-h-48 mx-auto rounded" />
                      ) : (
                        <>
                          <ImageIcon className="h-12 w-12 mx-auto mb-4 text-[#00ff99]/50" />
                          <p className="text-gray-400">Click to upload PNG, JPG, or WebP</p>
                        </>
                      )}
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <Button
                      onClick={handleGeneratePreview}
                      disabled={isGenerating || isSaving || !imageUrl}
                      variant="outline"
                      className="h-12 border-[#00ff99]/30 text-white hover:bg-[#00ff99]/10"
                    >
                      {isGenerating ? (
                        <>
                          <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                          Generating...
                        </>
                      ) : (
                        <>
                          <Box className="h-5 w-5 mr-2" />
                          Preview (Free)
                        </>
                      )}
                    </Button>
                    
                    <Button
                      onClick={handleSaveToLibrary}
                      disabled={isGenerating || isSaving || !imageUrl || credits < CREDIT_COST}
                      className="h-12 bg-[#00ff99] text-black hover:bg-[#00ff99]/90 font-semibold"
                    >
                      {isSaving ? (
                        <>
                          <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        <>
                          <Save className="h-5 w-5 mr-2" />
                          Save ({CREDIT_COST} credits)
                        </>
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>

              {/* Preview Panel */}
              <Card className="bg-[#1a1a1a] border-[#00ff99]/20">
                <CardHeader>
                  <CardTitle className="text-white flex items-center justify-between">
                    3D Preview
                    {currentModel && (
                      <Badge variant={currentModel.preview_only ? "secondary" : "default"}>
                        {currentModel.preview_only ? "Preview Only" : "Saved"}
                      </Badge>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="bg-[#0a0a0a] rounded-lg h-[280px] sm:h-[400px] flex items-center justify-center border border-[#00ff99]/20">
                    <Canvas camera={{ position: [0, 0, 3], fov: 60 }}>
                      <Suspense fallback={null}>
                        <ambientLight intensity={0.5} />
                        <directionalLight position={[10, 10, 5]} intensity={1} />
                        <Center>
                          {currentModel && !currentModel.preview_only ? (
                            <Model url={currentModel.model_url} />
                          ) : (
                            <PlaceholderMesh />
                          )}
                        </Center>
                        <OrbitControls enableDamping />
                      </Suspense>
                    </Canvas>
                  </div>
                  
                  {currentModel && (
                    <div className="flex gap-3 mt-4">
                      <Button 
                        onClick={handleDownload} 
                        disabled={currentModel.preview_only}
                        variant="outline" 
                        className="flex-1 border-[#00ff99]/30 text-white"
                      >
                        <Download className="h-4 w-4 mr-2" />
                        Download GLB
                      </Button>
                      <Button 
                        onClick={() => window.open(currentModel.model_url, '_blank')}
                        variant="outline" 
                        className="flex-1 border-[#00ff99]/30 text-white"
                      >
                        <ExternalLink className="h-4 w-4 mr-2" />
                        Open URL
                      </Button>
                      <Button 
                        onClick={handleClear} 
                        variant="outline" 
                        className="border-[#00ff99]/30 text-white"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* My Library Tab */}
          <TabsContent value="my-library">
            <Card className="bg-[#1a1a1a] border-[#00ff99]/20">
              <CardContent className="p-6">
                {savedModels.length === 0 ? (
                  <div className="text-center py-12 text-gray-500">
                    <Database className="h-16 w-16 mx-auto mb-4 opacity-20" />
                    <p>No saved models yet</p>
                    <p className="text-sm mt-2">Generate and save 3D models to build your library</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {savedModels.map((model) => (
                      <Card key={model.id} className="bg-[#0a0a0a] border-[#00ff99]/20">
                        <CardContent className="p-4 space-y-3">
                          <div className="bg-[#1a1a1a] h-32 rounded flex items-center justify-center border border-[#00ff99]/20 overflow-hidden">
                            {model.source_image ? (
                              <img src={model.source_image} alt="Source" className="h-full object-cover" />
                            ) : (
                              <Box className="h-12 w-12 text-[#00ff99]/50" />
                            )}
                          </div>
                          <div>
                            <p className="text-xs text-gray-400">
                              {new Date(model.created_at).toLocaleDateString()}
                            </p>
                            {model.prompt && (
                              <p className="text-sm text-white truncate mt-1">{model.prompt}</p>
                            )}
                          </div>
                          <div className="flex gap-2">
                            <Button 
                              size="sm" 
                              variant="outline" 
                              className="flex-1 border-[#00ff99]/30 text-white"
                              onClick={() => window.open(model.model_url, '_blank')}
                            >
                              <Download className="h-4 w-4 mr-1" />
                              Download
                            </Button>
                            <Button 
                              size="sm" 
                              variant="outline" 
                              className="border-red-500/30 text-red-400 hover:bg-red-500/10"
                              onClick={() => handleDeleteModel(model.id)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Footer */}
        <div className="hidden sm:flex fixed bottom-4 right-4 text-xs text-gray-600 items-center gap-2">
          <Box className="h-3 w-3 text-[#00ff99]" />
          <span>Powered by <span className="text-[#00ff99] font-semibold">Hunyuan 3D</span></span>
        </div>
      </div>
    </div>
  );
}

export default function MeshGenerator() {
  return (
    <ProtectedRoute loadingText="Loading 3D generator...">
      <MeshGeneratorContent />
    </ProtectedRoute>
  );
}
