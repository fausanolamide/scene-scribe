import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

interface CardSkeletonProps {
  /** Number of skeleton cards to show */
  count?: number;
  /** Card layout variant */
  variant?: 'default' | 'compact' | 'detailed';
  /** Additional CSS classes for the grid container */
  className?: string;
}

/**
 * CardSkeleton - Reusable loading skeleton for card grids
 * 
 * @example
 * // Default usage
 * {isLoading ? <CardSkeleton count={6} /> : <ActualContent />}
 * 
 * // Compact variant for smaller cards
 * <CardSkeleton count={4} variant="compact" />
 */
export function CardSkeleton({ 
  count = 6, 
  variant = 'default',
  className 
}: CardSkeletonProps) {
  return (
    <div className={cn('grid gap-4 md:grid-cols-2 lg:grid-cols-3', className)}>
      {[...Array(count)].map((_, i) => (
        <Card key={i}>
          <CardHeader className="space-y-2">
            <Skeleton className={cn(
              'h-4 rounded',
              variant === 'compact' ? 'w-1/2' : 'w-3/4'
            )} />
            {variant !== 'compact' && (
              <Skeleton className="h-3 w-1/2 rounded" />
            )}
          </CardHeader>
          <CardContent>
            {variant === 'detailed' ? (
              <div className="space-y-2">
                <Skeleton className="h-4 w-full rounded" />
                <Skeleton className="h-4 w-4/5 rounded" />
                <Skeleton className="h-4 w-3/5 rounded" />
              </div>
            ) : (
              <Skeleton className={cn(
                'w-full rounded',
                variant === 'compact' ? 'h-12' : 'h-20'
              )} />
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/**
 * Single skeleton card for specific use cases
 */
export function SingleCardSkeleton({ 
  variant = 'default' 
}: Pick<CardSkeletonProps, 'variant'>) {
  return (
    <Card>
      <CardHeader className="space-y-2">
        <Skeleton className={cn(
          'h-5 rounded',
          variant === 'compact' ? 'w-1/2' : 'w-3/4'
        )} />
        {variant !== 'compact' && (
          <Skeleton className="h-3 w-1/2 rounded" />
        )}
      </CardHeader>
      <CardContent>
        <Skeleton className="h-24 w-full rounded" />
      </CardContent>
    </Card>
  );
}

