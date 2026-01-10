import React from 'react';
import { Badge } from '@/components/ui/badge';
import { Loader2, CheckCircle, XCircle, Clock, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export type JobStatus = 'pending' | 'queued' | 'processing' | 'running' | 'finishing' | 'done' | 'completed' | 'failed';

interface JobStatusBadgeProps {
  status: JobStatus;
  showLabel?: boolean;
  size?: 'sm' | 'md' | 'lg';
  onRetry?: () => void;
  className?: string;
}

const statusConfig: Record<JobStatus, {
  label: string;
  variant: 'default' | 'secondary' | 'destructive' | 'outline';
  icon: React.ReactNode;
  className: string;
}> = {
  pending: {
    label: 'Pending',
    variant: 'outline',
    icon: <Clock className="h-3 w-3" />,
    className: 'border-orange-400 text-orange-600 bg-orange-50 dark:bg-orange-950/20'
  },
  queued: {
    label: 'Queued',
    variant: 'outline',
    icon: <Clock className="h-3 w-3" />,
    className: 'border-orange-400 text-orange-600 bg-orange-50 dark:bg-orange-950/20'
  },
  processing: {
    label: 'Processing',
    variant: 'secondary',
    icon: <Loader2 className="h-3 w-3 animate-spin" />,
    className: 'border-blue-400 text-blue-600 bg-blue-50 dark:bg-blue-950/20'
  },
  running: {
    label: 'Running',
    variant: 'secondary',
    icon: <Loader2 className="h-3 w-3 animate-spin" />,
    className: 'border-blue-400 text-blue-600 bg-blue-50 dark:bg-blue-950/20'
  },
  finishing: {
    label: 'Finishing',
    variant: 'secondary',
    icon: <Loader2 className="h-3 w-3 animate-spin" />,
    className: 'border-blue-400 text-blue-600 bg-blue-50 dark:bg-blue-950/20'
  },
  done: {
    label: 'Completed',
    variant: 'default',
    icon: <CheckCircle className="h-3 w-3" />,
    className: 'border-green-400 text-green-600 bg-green-50 dark:bg-green-950/20'
  },
  completed: {
    label: 'Completed',
    variant: 'default',
    icon: <CheckCircle className="h-3 w-3" />,
    className: 'border-green-400 text-green-600 bg-green-50 dark:bg-green-950/20'
  },
  failed: {
    label: 'Failed',
    variant: 'destructive',
    icon: <XCircle className="h-3 w-3" />,
    className: 'border-red-400 text-red-600 bg-red-50 dark:bg-red-950/20'
  }
};

const sizeConfig = {
  sm: 'text-xs px-2 py-0.5',
  md: 'text-sm px-2.5 py-0.5',
  lg: 'text-base px-3 py-1'
};

export function JobStatusBadge({ 
  status, 
  showLabel = true, 
  size = 'md',
  onRetry,
  className 
}: JobStatusBadgeProps) {
  const config = statusConfig[status] || statusConfig.pending;

  return (
    <div className="flex items-center gap-2">
      <Badge 
        variant="outline"
        className={cn(
          'flex items-center gap-1.5 font-medium border',
          config.className,
          sizeConfig[size],
          className
        )}
      >
        {config.icon}
        {showLabel && <span>{config.label}</span>}
      </Badge>
      
      {status === 'failed' && onRetry && (
        <Button
          variant="ghost"
          size="sm"
          onClick={onRetry}
          className="h-6 px-2 text-xs"
        >
          <RotateCcw className="h-3 w-3 mr-1" />
          Retry
        </Button>
      )}
    </div>
  );
}

// Animated pulse indicator for real-time status
export function JobStatusDot({ status }: { status: JobStatus }) {
  const colorMap: Record<JobStatus, string> = {
    pending: 'bg-orange-400',
    queued: 'bg-orange-400',
    processing: 'bg-blue-400 animate-pulse',
    running: 'bg-blue-400 animate-pulse',
    finishing: 'bg-blue-400 animate-pulse',
    done: 'bg-green-400',
    completed: 'bg-green-400',
    failed: 'bg-red-400'
  };

  return (
    <span className={cn(
      'inline-block h-2 w-2 rounded-full',
      colorMap[status]
    )} />
  );
}
