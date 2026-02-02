import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Box, Sparkles, Rocket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNavigate } from 'react-router-dom';

export function ThreeDGeneratorContent() {
  const navigate = useNavigate();

  return (
    <div className="flex items-center justify-center min-h-[60vh] p-6">
      <Card className="w-full max-w-2xl border-primary/20 bg-gradient-to-b from-background to-primary/5 shadow-2xl relative overflow-hidden">
        {/* Decorative background elements */}
        <div className="absolute top-0 right-0 p-12 opacity-5">
           <Box className="w-64 h-64 rotate-12" />
        </div>
        
        <CardContent className="flex flex-col items-center text-center p-12 space-y-8 relative z-10">
          <div className="relative">
            <div className="absolute inset-0 bg-primary/20 blur-xl rounded-full animate-pulse" />
            <div className="bg-background p-4 rounded-2xl border border-primary/20 shadow-xl relative transform transition-transform hover:scale-105 duration-300">
              <Box className="w-16 h-16 text-primary" />
            </div>
            <Badge className="absolute -top-3 -right-3 px-3 py-1 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 border-0 shadow-lg animate-bounce">
              Coming Soon
            </Badge>
          </div>

          <div className="space-y-4 max-w-lg">
            <h2 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-primary to-primary/60">
              New 3D Engine Loading...
            </h2>
            <p className="text-muted-foreground text-lg leading-relaxed">
              We're upgrading our 3D generation engine to bring you high-fidelity models, 
              faster processing, and cleaner topology. Get ready for a whole new level of creation.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 w-full max-w-xl text-left">
            <div className="p-4 rounded-xl bg-background/50 border border-primary/10 backdrop-blur-sm">
              <Sparkles className="w-5 h-5 text-amber-500 mb-2" />
              <h3 className="font-semibold text-sm mb-1">Higher Quality</h3>
              <p className="text-xs text-muted-foreground">Detailed textures & geometry</p>
            </div>
            <div className="p-4 rounded-xl bg-background/50 border border-primary/10 backdrop-blur-sm">
              <Rocket className="w-5 h-5 text-blue-500 mb-2" />
              <h3 className="font-semibold text-sm mb-1">Faster Speed</h3>
              <p className="text-xs text-muted-foreground">Rapid generation times</p>
            </div>
            <div className="p-4 rounded-xl bg-background/50 border border-primary/10 backdrop-blur-sm">
              <Box className="w-5 h-5 text-green-500 mb-2" />
              <h3 className="font-semibold text-sm mb-1">Better Export</h3>
              <p className="text-xs text-muted-foreground">Optimized GLB & FBX files</p>
            </div>
          </div>

          <div className="pt-4">
            <Button 
              size="lg" 
              onClick={() => navigate('/dashboard')}
              className="gap-2 shadow-lg shadow-primary/25 hover:shadow-primary/40 transition-shadow"
            >
              Back to Dashboard
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
