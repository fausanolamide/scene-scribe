import { useLocation, Link } from "react-router-dom";
import { useEffect } from "react";
import { Film, Home, ArrowLeft, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";

const NotFound = () => {
  const location = useLocation();
  const { user } = useAuth();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname
    );
  }, [location.pathname]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background p-4">
      {/* Animated film reel decoration */}
      <div className="relative mb-8">
        <div className="w-32 h-32 rounded-full border-4 border-primary/20 flex items-center justify-center">
          <Film className="h-16 w-16 text-primary animate-pulse" />
        </div>
        <div className="absolute -top-2 -right-2 w-8 h-8 rounded-full bg-destructive flex items-center justify-center">
          <span className="text-destructive-foreground font-bold text-sm">!</span>
        </div>
      </div>

      {/* Error message */}
      <div className="text-center max-w-md">
        <h1 className="text-7xl font-bold text-primary mb-4">404</h1>
        <h2 className="text-2xl font-semibold text-foreground mb-2">
          Scene Not Found
        </h2>
        <p className="text-muted-foreground mb-2">
          Looks like this scene didn't make the final cut.
        </p>
        <p className="text-sm text-muted-foreground/70 mb-8">
          The page <code className="px-2 py-1 bg-muted rounded text-sm">{location.pathname}</code> doesn't exist.
        </p>

        {/* Action buttons */}
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Button asChild>
            <Link to={user ? "/dashboard" : "/"}>
              <Home className="h-4 w-4 mr-2" />
              {user ? "Go to Dashboard" : "Go Home"}
            </Link>
          </Button>
          <Button variant="outline" onClick={() => window.history.back()}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            Go Back
          </Button>
        </div>
      </div>

      {/* Quick links */}
      <div className="mt-12 text-center">
        <p className="text-sm text-muted-foreground mb-4">Or try one of these:</p>
        <div className="flex flex-wrap gap-2 justify-center">
          {user ? (
            <>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/dashboard">Projects</Link>
              </Button>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/script-breakdown">Script Breakdown</Link>
              </Button>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/ai-chat">AI Assistant</Link>
              </Button>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/settings">Settings</Link>
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/auth">Sign In</Link>
              </Button>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/waitlist">Join Waitlist</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default NotFound;
