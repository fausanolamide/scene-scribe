/* 
 * [VFX_ANIMATION] VFX & Animation Studio for Nollywood Productions
 * Core Features: Storyboard, Image Generator, Motion Generator
 * Market: Pan-African indie studios & students with budget-conscious workflows
 */

import { Sparkles } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ProtectedRoute } from '@/components/ProtectedRoute';

// Import content components from their respective pages
import { MeshGeneratorContent } from '@/pages/MeshGenerator';
import { StoryboardContent } from '@/pages/Storyboard';
import { MotionGeneratorContent } from '@/pages/MotionGenerator';

function VFXAnimationContent() {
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
          <TabsTrigger value="motion">Motion Generator</TabsTrigger>
        </TabsList>

        {/* Storyboard Tab - Embedded Content */}
        <TabsContent value="storyboard" className="space-y-6">
          <StoryboardContent />
        </TabsContent>

        {/* Image Generator Tab - Embedded Content */}
        <TabsContent value="image" className="space-y-6">
          <MeshGeneratorContent />
        </TabsContent>

        {/* Motion Generator Tab - Embedded Content */}
        <TabsContent value="motion" className="space-y-6">
          <MotionGeneratorContent />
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