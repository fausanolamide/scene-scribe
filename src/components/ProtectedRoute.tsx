import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { LoadingSpinner } from '@/components/ui/loading-spinner';

interface ProtectedRouteProps {
  children: React.ReactNode;
  /** Where to redirect if not authenticated (default: /auth) */
  redirectTo?: string;
  /** Optional loading text */
  loadingText?: string;
}

/**
 * ProtectedRoute - Wraps pages that require authentication
 * 
 * Handles:
 * - Loading state while checking auth
 * - Redirect to auth page if not authenticated
 * - Prevents content flash before redirect
 * 
 * @example
 * // In your page component:
 * export default function Dashboard() {
 *   return (
 *     <ProtectedRoute>
 *       <DashboardContent />
 *     </ProtectedRoute>
 *   );
 * }
 * 
 * // Or wrap in routes:
 * <Route path="/dashboard" element={
 *   <ProtectedRoute><Dashboard /></ProtectedRoute>
 * } />
 */
export function ProtectedRoute({ 
  children, 
  redirectTo = '/auth',
  loadingText 
}: ProtectedRouteProps) {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && !user) {
      navigate(redirectTo, { replace: true });
    }
  }, [user, loading, navigate, redirectTo]);

  // Show loading while checking auth
  if (loading) {
    return <LoadingSpinner fullPage text={loadingText} />;
  }

  // Show loading while redirect happens (prevents content flash)
  if (!user) {
    return <LoadingSpinner fullPage />;
  }

  return <>{children}</>;
}

/**
 * Higher-order component version for class components or complex cases
 */
export function withProtectedRoute<P extends object>(
  WrappedComponent: React.ComponentType<P>,
  options?: { redirectTo?: string; loadingText?: string }
) {
  return function ProtectedComponent(props: P) {
    return (
      <ProtectedRoute {...options}>
        <WrappedComponent {...props} />
      </ProtectedRoute>
    );
  };
}

