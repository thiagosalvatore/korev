import type { ReactNode } from 'react';
import { FileRow } from '../../../design-system';
import type { FileChange } from '../../../shared/model';

export function FileButton({
  change,
  active,
  reviewed,
  onClick,
}: {
  change: FileChange;
  active: boolean;
  reviewed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={change.path}
      aria-current={active ? 'true' : undefined}
      className="block w-full border-0 bg-transparent p-0 text-left"
      onClick={onClick}
    >
      <FileRow {...change} active={active} reviewed={reviewed} />
    </button>
  );
}

export function ReviewLayout({
  label,
  shown,
  list,
  footer,
  children,
}: {
  label: string;
  shown: string;
  list: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1">
      <aside
        aria-label={label}
        className="flex w-56 flex-none flex-col border-r border-border-1 bg-surface lg:w-80"
      >
        <div className="min-h-0 flex-1 overflow-y-auto p-2">{list}</div>
        {footer}
      </aside>
      <div key={shown} className="min-h-0 min-w-0 flex-1 overflow-auto">
        {children}
      </div>
    </div>
  );
}
