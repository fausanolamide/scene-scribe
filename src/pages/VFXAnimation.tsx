/* 
 * [VFX_ANIMATION] VFX & Animation Studio for Nollywood Productions
 * Core Features: Storyboard, Image Generator, Motion Generator
 * Market: Pan-African indie studios & students with budget-conscious workflows
 */

import { useState } from 'react';
import { Sparkles, Box, Film, Layout, ArrowRight, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useNavigate } from 'react-router-dom';

// Import content component for Image Generator
import { MeshGeneratorContent } from '@/pages/MeshGenerator';

function VFXAnimationContent() {
  const navigate = useNavigate();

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

        {/* Storyboard Tab */}
        <TabsContent value="storyboard" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Layout className="h-5 w-5" />
                Storyboard
              </CardTitle>
              <CardDescription>
                Create and manage visual storyboards for your productions
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-center py-8">
                <Layout className="h-16 w-16 mx-auto mb-4 text-primary opacity-70" />
                <h3 className="text-xl font-semibold mb-2">Storyboard Creator</h3>
                <p className="text-muted-foreground mb-4">
                  Plan your scenes visually with AI-assisted storyboard generation
                </p>
                <Button onClick={() => navigate('/storyboard')} className="gap-2">
                  Open Storyboard
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Image Generator Tab - Embedded Content */}
        <TabsContent value="image" className="space-y-6">
          <MeshGeneratorContent />
        </TabsContent>

        {/* Motion Generator Tab */}
        <TabsContent value="motion" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Film className="h-5 w-5" />
                Motion Generator
              </CardTitle>
              <CardDescription>
                Generate professional mocap data from text descriptions
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-center py-8">
                <Film className="h-16 w-16 mx-auto mb-4 text-primary opacity-70" />
                <h3 className="text-xl font-semibold mb-2">Motion Capture Generator</h3>
                <p className="text-muted-foreground mb-4">
                  Generate professional mocap data for Maya, Blender, and Unreal Engine
                </p>
                <Button onClick={() => navigate('/motion-generator')} className="gap-2">
                  Open Motion Generator
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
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