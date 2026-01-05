import { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PageHeaderProps {
  /** Page icon */
  icon?: LucideIcon;
  /** Page title */
  title: string;
  /** Page description */
  description?: string;
  /** Additional content on the right side (e.g., action buttons) */
  actions?: React.ReactNode;
  /** Additional CSS classes */
  className?: string;
  /** Badge to show next to title */
  badge?: React.ReactNode;
}

/**
 * PageHeader - Consistent page header across all pages
 * 
 * @example
 * <PageHeader
 *   icon={FolderOpen}
 *   title="Projects"
 *   description="Manage your film production projects"
 *   actions={<Button>New Project</Button>}
 * />
 */
export function PageHeader({
  icon: Icon,
  title,
  description,
  actions,
  className,
  badge,
}: PageHeaderProps) {
  return (
    <div className={cn('flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-6', className)}>
      <div className="flex items-start gap-3">
        {Icon && (
          <div className="p-2 bg-primary/10 rounded-lg shrink-0">
            <Icon className="h-6 w-6 text-primary" />
          </div>
        )}
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl md:text-3xl font-bold text-foreground">{title}</h1>
            {badge}
          </div>
          {description && (
            <p className="text-muted-foreground mt-1">{description}</p>
          )}
        </div>
      </div>
      {actions && (
        <div className="flex items-center gap-2 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}

/**
 * Compact page header for sidebars or smaller sections
 */
export function SectionHeader({
  title,
  description,
  actions,
  className,
}: Omit<PageHeaderProps, 'icon' | 'badge'>) {
  return (
    <div className={cn('flex items-center justify-between mb-4', className)}>
      <div>
        <h3 className="text-lg font-semibold">{title}</h3>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions}
    </div>
  );
}

