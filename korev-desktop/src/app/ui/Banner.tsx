import type { ReactNode } from 'react';
import { cn } from '../../design-system';

export function Banner({
  tone,
  icon,
  children,
  action,
  className,
}: {
  tone: 'warning' | 'danger' | 'neutral';
  icon: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm',
        tone === 'warning' && 'bg-warning-subtle text-warning-text',
        tone === 'danger' && 'bg-danger-subtle text-danger-text',
        tone === 'neutral' && 'bg-active text-fg-2',
        className,
      )}
    >
      {icon}
      <span className="flex-1">{children}</span>
      {action}
    </div>
  );
}
