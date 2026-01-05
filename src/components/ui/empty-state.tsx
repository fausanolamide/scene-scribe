import { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  /** Icon to display */
  icon: LucideIcon;
  /** Main title */
  title: string;
  /** Description text */
  description?: string;
  /** Action button text */
  actionLabel?: string;
  /** Action button click handler */
  onAction?: () => void;
  /** Wrap in Card component */
  variant?: 'card' | 'inline';
  /** Additional CSS classes */
  className?: string;
  /** Secondary action */
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
}

/**
 * EmptyState - Consistent empty state display across the app
 * 
 * @example
 * // Basic usage
 * <EmptyState
 *   icon={FolderOpen}
 *   title="No projects yet"
 *   description="Create your first project to get started"
 *   actionLabel="Create Project"
 *   onAction={() => setOpen(true)}
 * />
 * 
 * // Card variant (wrapped in Card)
 * <EmptyState
 *   variant="card"
 *   icon={FileText}
 *   title="No scripts uploaded"
 * />
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  variant = 'inline',
  className,
  secondaryAction,
}: EmptyStateProps) {
  const content = (
    <div className={cn('text-center py-12', className)}>
      <div className="mx-auto w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
        <Icon className="h-8 w-8 text-muted-foreground" />
      </div>
      <h3 className="text-lg font-semibold mb-2">{title}</h3>
      {description && (
        <p className="text-muted-foreground max-w-sm mx-auto mb-6">
          {description}
        </p>
      )}
      {(actionLabel && onAction) && (
        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          <Button onClick={onAction}>
            {actionLabel}
          </Button>
          {secondaryAction && (
            <Button variant="outline" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </Button>
          )}
        </div>
      )}
    </div>
  );

  if (variant === 'card') {
    return (
      <Card>
        <CardContent className="p-0">
          {content}
        </CardContent>
      </Card>
    );
  }

  return content;
}

/**
 * Compact empty state for smaller spaces
 */
export function EmptyStateCompact({
  icon: Icon,
  message,
  className,
}: {
  icon: LucideIcon;
  message: string;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center py-8 text-center', className)}>
      <Icon className="h-8 w-8 text-muted-foreground/50 mb-2" />
      <p className="text-sm text-muted-foreground">{message}</p>
    </div>
  );
}

