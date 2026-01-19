/* 
 * [VFX_ANIMATION] VFX & Animation Studio for Nollywood Productions
 * Core Features: Audio Cleanup, Image Generator, 3D & Motion Generator
 * Market: Pan-African indie studios & students with budget-conscious workflows
 */

import { useState } from 'react';
import { Sparkles, Box, Film, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useNavigate } from 'react-router-dom';

// Import content components from their respective pages
import { AudioCleanupContent } from '@/pages/AudioCleanup';
import { MeshGeneratorContent } from '@/pages/MeshGenerator';

/* 
 * [COMMENTED_OUT] Roto Scoping and Color Process features
 * These are temporarily disabled and can be re-enabled later.
 * See git history for full implementation details.
 */

function VFXAnimationContent() {
  const navigate = useNavigate();
  const [generatorMode, setGeneratorMode] = useState<'3d' | 'motion'>('3d');

  return (
    <div className="container mx-auto p-6">
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2 bg-primary/10 rounded-lg">
            <Sparkles className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold">VFX & Animation Studio</h1>
            <p className="text-muted-foreground">
              AI-powered visual effects and animation tools for Nollywood productions
            </p>
          </div>
        </div>
      </div>

      <Tabs defaultValue="audio" className="space-y-6">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="audio">Audio Cleanup</TabsTrigger>
          <TabsTrigger value="image">Image Generator</TabsTrigger>
          <TabsTrigger value="generator">Generator</TabsTrigger>
        </TabsList>

        {/* Audio Cleanup Tab - Embedded Content */}
        <TabsContent value="audio" className="space-y-6">
          <AudioCleanupContent />
        </TabsContent>

        {/* Image Generator Tab - Embedded Content */}
        <TabsContent value="image" className="space-y-6">
          <MeshGeneratorContent />
        </TabsContent>

        {/* Generator Tab - Contains 3D and Motion Generator Links */}
        <TabsContent value="generator" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Generator</CardTitle>
              <CardDescription>
                Choose between 3D model generation or motion capture data generation
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Mode Selection */}
              <div className="flex gap-4 mb-6">
                <Button
                  variant={generatorMode === '3d' ? 'default' : 'outline'}
                  onClick={() => setGeneratorMode('3d')}
                  className="flex-1 gap-2"
                >
                  <Box className="h-4 w-4" />
                  3D Generator
                </Button>
                <Button
                  variant={generatorMode === 'motion' ? 'default' : 'outline'}
                  onClick={() => setGeneratorMode('motion')}
                  className="flex-1 gap-2"
                >
                  <Film className="h-4 w-4" />
                  Motion Generator
                </Button>
              </div>

              {/* 3D Generator Content */}
              {generatorMode === '3d' && (
                <div className="text-center py-8">
                  <Box className="h-16 w-16 mx-auto mb-4 text-primary opacity-70" />
                  <h3 className="text-xl font-semibold mb-2">3D Model Generator</h3>
                  <p className="text-muted-foreground mb-4">
                    Generate 3D models from images or text descriptions for use in your productions
                  </p>
                  <Button onClick={() => navigate('/mesh-generator')} className="gap-2">
                    Open 3D Generator
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              )}

              {/* Motion Generator Content */}
              {generatorMode === 'motion' && (
                <div className="text-center py-8">
                  <Film className="h-16 w-16 mx-auto mb-4 text-primary opacity-70" />
                  <h3 className="text-xl font-semibold mb-2">Motion Generator</h3>
                  <p className="text-muted-foreground mb-4">
                    Generate professional mocap data from text descriptions for Maya, Blender, and Unreal Engine
                  </p>
                  <Button onClick={() => navigate('/motion-generator')} className="gap-2">
                    Open Motion Generator
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 
         * [COMMENTED_OUT] Roto Scoping and Color Process Tabs
         * These features are temporarily disabled. See git history for implementation.
         */}

      </Tabs>
    </div>
  );
}

export default function VFXAnimation() {
  return (
    <ProtectedRoute loadingText="Loading VFX studio...">
      <VFXAnimationContent />
    </ProtectedRoute>
  );
}