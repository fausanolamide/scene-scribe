import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import Waitlist from "./pages/Waitlist";
import StudioWaitlist from "./pages/StudioWaitlist";
import Dashboard from "./pages/Dashboard";
import Admin from "./pages/Admin";
import ProjectWorkspace from "./pages/ProjectWorkspace";
import Payment from "./pages/Payment";
import AIChat from "./pages/AIChat";
import AudioCleanup from "./pages/AudioCleanup";
import VFXAnimation from "./pages/VFXAnimation";
import TextToImageGenerator from "./pages/TextToImageGenerator";
import MotionGenerator from "./pages/MotionGenerator";
import Storyboard from "./pages/Storyboard";
import ScriptBreakdown from "./pages/ScriptBreakdown";
import Settings from "./pages/Settings";
import Jobs from "./pages/Jobs";
import AssetLibrary from "./pages/AssetLibrary";
import NotFound from "./pages/NotFound";
import ResetPassword from "./pages/ResetPassword";
import { AppSidebar } from "@/components/AppSidebar";
import { ThemeProvider } from 'next-themes';

const queryClient = new QueryClient();

function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) {
    return <LoadingSpinner fullPage text="Loading NollyAI..." />;
  }

  if (!user) {
    return children;
  }

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full">
        <AppSidebar />
        <div className="flex-1 flex flex-col">
          <header className="h-12 flex items-center border-b px-4">
            <SidebarTrigger />
          </header>
          <main className="flex-1">
            {children}
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <AuthProvider>
            <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
              <AppLayout>
                <Routes>
                  <Route path="/" element={<Index />} />
                  <Route path="/auth" element={<Auth />} />
                  <Route path="/reset-password" element={<ResetPassword />} />
                  <Route path="/waitlist" element={<Waitlist />} />
                  <Route path="/studio-waitlist" element={<StudioWaitlist />} />
                  <Route path="/dashboard" element={<Dashboard />} />
                  <Route path="/project/:id" element={<ProjectWorkspace />} />
                  <Route path="/ai-chat" element={<AIChat />} />
                  <Route path="/audio-cleanup" element={<AudioCleanup />} />
                  <Route path="/vfx-animation" element={<VFXAnimation />} />
                  <Route path="/vfx-animation/:projectId" element={<VFXAnimation />} />
                  <Route path="/image-generator" element={<TextToImageGenerator />} />
                  <Route path="/motion-generator" element={<MotionGenerator />} />
                  <Route path="/storyboard" element={<Storyboard />} />
                  <Route path="/script-breakdown" element={<ScriptBreakdown />} />
                  <Route path="/payment" element={<Payment />} />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="/jobs" element={<Jobs />} />
                  <Route path="/asset-library" element={<AssetLibrary />} />
                  <Route path="/admin" element={<Admin />} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </AppLayout>
            </ThemeProvider>
          </AuthProvider>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
