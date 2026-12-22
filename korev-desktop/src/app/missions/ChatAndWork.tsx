import type { ReactNode } from 'react';
import { cn } from '../../design-system';
import { setUi, useUi, type MissionPane } from '../ui-store';

const PANES: { id: MissionPane; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'work', label: 'Work' },
];

export function ChatAndWork({
  chat,
  work,
  workFirst = false,
}: {
  chat: ReactNode;
  work: ReactNode | null;
  workFirst?: boolean;
}) {
  const chosen = useUi((ui) => ui.missionPane);
  const workHidden = useUi((ui) => ui.workHidden);
  const shown = work ? (chosen ?? (workFirst ? 'work' : 'chat')) : 'chat';
  const besideChat = Boolean(work) && !workHidden;
  const paneClass = (pane: MissionPane) =>
    cn(
      'min-h-0 min-w-0 flex-col @4xl:flex',
      shown === pane ? 'flex' : 'hidden',
    );
  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      {work ? (
        <div className="flex gap-1 border-b border-border-1 px-3 py-1.5 @4xl:hidden">
          {PANES.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={shown === id}
              className="cursor-pointer rounded-md border-0 bg-transparent px-2.5 py-1 text-sm text-fg-2 aria-pressed:bg-active aria-pressed:text-fg-1"
              onClick={() => setUi({ missionPane: id })}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}
      <div
        className={cn(
          'grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)]',
          besideChat &&
            (workFirst
              ? '@4xl:grid-cols-[minmax(320px,1fr)_2fr]'
              : '@4xl:grid-cols-[minmax(360px,4fr)_5fr]'),
        )}
      >
        <section aria-label="Chat" className={paneClass('chat')}>
          {chat}
        </section>
        {work ? (
          <section
            aria-label="Work"
            data-mission-work
            className={cn(
              paneClass('work'),
              '@4xl:border-l @4xl:border-border-1',
              workHidden && '@4xl:hidden',
            )}
          >
            {work}
          </section>
        ) : null}
      </div>
    </div>
  );
}
