import type { ReactNode } from 'react';
import type { Mission } from '../../../shared/missions';
import type { AppState } from '../../../shared/model';
import { SendComments } from './pending-comments';

export function ReviewLayout({
  state,
  mission,
  label,
  shown,
  list,
  children,
}: {
  state: AppState;
  mission: Mission;
  label: string;
  shown: string;
  list: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1">
      <aside
        aria-label={label}
        className="flex w-56 flex-none flex-col border-r border-border-1 bg-surface lg:w-80"
      >
        <div className="min-h-0 flex-1 overflow-y-auto p-2">{list}</div>
        <SendComments state={state} mission={mission} />
      </aside>
      <div key={shown} className="min-h-0 min-w-0 flex-1 overflow-auto">
        {children}
      </div>
    </div>
  );
}
