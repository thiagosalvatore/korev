import { useState, type ReactNode } from 'react';
import { cn } from '../../design-system';

const PANES = ['Chat', 'Work'] as const;

export function ChatAndWork({
  chat,
  work,
}: {
  chat: ReactNode;
  work: ReactNode;
}) {
  const [shown, setShown] = useState<(typeof PANES)[number]>('Chat');
  const paneClass = (pane: (typeof PANES)[number]) =>
    cn(
      'min-h-0 min-w-0 flex-col @4xl:flex',
      shown === pane ? 'flex' : 'hidden',
    );
  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <div className="flex gap-1 border-b border-border-1 px-3 py-1.5 @4xl:hidden">
        {PANES.map((pane) => (
          <button
            key={pane}
            type="button"
            aria-pressed={shown === pane}
            className="cursor-pointer rounded-md border-0 bg-transparent px-2.5 py-1 text-sm text-fg-2 aria-pressed:bg-active aria-pressed:text-fg-1"
            onClick={() => setShown(pane)}
          >
            {pane}
          </button>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 @4xl:grid-cols-[minmax(360px,2fr)_3fr]">
        <section aria-label="Chat" className={paneClass('Chat')}>
          {chat}
        </section>
        <section
          aria-label="Work"
          className={cn(
            paneClass('Work'),
            '@4xl:border-l @4xl:border-border-1',
          )}
        >
          {work}
        </section>
      </div>
    </div>
  );
}
