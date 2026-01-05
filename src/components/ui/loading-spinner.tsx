import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

interface LoadingSpinnerProps {
  /** Size variant */
  size?: 'sm' | 'md' | 'lg';
  /** Additional CSS classes */
  className?: string;
  /** Show full page centered spinner */
  fullPage?: boolean;
  /** Optional loading text */
  text?: string;
}

const sizeClasses = {
  sm: 'h-4 w-4',
  md: 'h-8 w-8',
  lg: 'h-12 w-12',
};

/**
 * LoadingSpinner - Consistent loading indicator across the app
 * 
 * @example
 * // Inline small spinner
 * <LoadingSpinner size="sm" />
 * 
 * // Full page loading
 * <LoadingSpinner fullPage />
 * 
 * // With text
 * <LoadingSpinner text="Loading your projects..." />
 */
export function LoadingSpinner({ 
  size = 'md', 
  className,
  fullPage = false,
  text
}: LoadingSpinnerProps) {
  const spinner = (
    <div className={cn('flex flex-col items-center justify-center gap-3', className)}>
      <Loader2 
        className={cn(
          'animate-spin text-primary',
          sizeClasses[size]
        )} 
      />
      {text && (
        <p className="text-sm text-muted-foreground animate-pulse">{text}</p>
      )}
    </div>
  );

  if (fullPage) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        {spinner}
      </div>
    );
  }

  return spinner;
}

