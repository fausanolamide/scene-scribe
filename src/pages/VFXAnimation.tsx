/* 
 * [VFX_ANIMATION] VFX & Animation Studio for Nollywood Productions
 * Core Features: Storyboard, Image Generator, Generator (3D + Motion)
 * Market: Pan-African indie studios & students with budget-conscious workflows
 */

import { useState } from 'react';
import { Sparkles, Box, Film } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { ProtectedRoute } from '@/components/ProtectedRoute';

// Import content components from their respective pages
import { TextToImageGeneratorContent } from '@/pages/TextToImageGenerator';
import { StoryboardContent } from '@/pages/Storyboard';
import { MotionGeneratorContent } from '@/pages/MotionGenerator';

function VFXAnimationContent() {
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

      <Tabs defaultValue="image" className="space-y-6">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="storyboard">Storyboard</TabsTrigger>
          <TabsTrigger value="image">Image Generator</TabsTrigger>
          <TabsTrigger value="generator">Generator</TabsTrigger>
        </TabsList>

        {/* Storyboard Tab - Embedded Content */}
        <TabsContent value="storyboard" className="space-y-6">
          <StoryboardContent />
        </TabsContent>

        {/* Image Generator Tab - Embedded Content */}
        <TabsContent value="image" className="space-y-6">
          <TextToImageGeneratorContent />
        </TabsContent>

        {/* Generator Tab - Contains both 3D and Motion Generator */}
        <TabsContent value="generator" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Generator</CardTitle>
              <CardDescription>
                Choose between 3D model generation or motion capture data generation
              </CardDescription>
            </CardHeader>
            <CardContent>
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
            </CardContent>
          </Card>

          {/* Conditional Content based on mode */}
          {generatorMode === '3d' && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Box className="h-5 w-5" />
                  3D Model Generator
                </CardTitle>
                <CardDescription>
                  Generate 3D models from images or text for use in your productions
                </CardDescription>
              </CardHeader>
              <CardContent className="text-center py-8">
                <Box className="h-16 w-16 mx-auto mb-4 text-primary opacity-70" />
                <h3 className="text-xl font-semibold mb-2">3D Model Generator</h3>
                <p className="text-muted-foreground mb-4">
                  Generate 3D models from images or text descriptions for Maya, Blender, and Unreal Engine
                </p>
                <p className="text-sm text-muted-foreground">
                  Coming soon - 3D generation will be available in a future update
                </p>
              </CardContent>
            </Card>
          )}

          {generatorMode === 'motion' && (
            <MotionGeneratorContent />
          )}
        </TabsContent>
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