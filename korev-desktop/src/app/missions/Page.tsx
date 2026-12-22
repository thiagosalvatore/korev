import type { ReactNode } from 'react';
import { cn, IconButton } from '../../design-system';
import { DRAG_REGION, NO_DRAG, TRAFFIC_LIGHT_GUTTER } from '../layout';
import { setUi, useUi } from '../ui-store';

export function Page({
  title,
  beside,
  actions,
  children,
}: {
  title?: string;
  beside?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const sidebar = useUi((ui) => ui.sidebar);
  return (
    <>
      <div className="@container flex-none">
        <header
          className={cn(
            'flex h-12 items-center gap-2 pr-3',
            title && 'border-b border-border-1',
            DRAG_REGION,
            sidebar ? 'pl-5' : TRAFFIC_LIGHT_GUTTER,
          )}
        >
          {sidebar ? null : (
            <IconButton
              icon="panel-left"
              label="Show sidebar"
              size="sm"
              className={NO_DRAG}
              onClick={() => setUi({ sidebar: true })}
            />
          )}
          {title ? (
            <h1 className="m-0 min-w-0 truncate text-md font-semibold text-fg-1">
              {title}
            </h1>
          ) : null}
          {beside}
          <span className="flex-1" />
          {actions ? (
            <div className={cn('flex flex-none items-center gap-2', NO_DRAG)}>
              {actions}
            </div>
          ) : null}
        </header>
      </div>
      {children}
    </>
  );
}

export function NotBuiltYet() {
  return (
    <p className="m-0 p-5 text-sm text-fg-3">This page is not built yet.</p>
  );
}
