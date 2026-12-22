import { useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '../../design-system';
import { setUi, useUi, type MissionPane } from '../ui-store';
import { useWorkBesideChat } from './shown-workspace';
import { MIN_PANE_WIDTH, SplitHandle } from './SplitHandle';

const PANES: MissionPane[] = ['chat', 'work'];
const CHAT_SHARE = 4 / 9;
const CHAT_SHARE_WORK_FIRST = 1 / 3;

export function ChatAndWork({
  chat,
  work,
  opensWork = true,
  workFirst = false,
  workLabel = 'Work',
}: {
  chat: ReactNode;
  work: ReactNode | null;
  opensWork?: boolean;
  workFirst?: boolean;
  workLabel?: string;
}) {
  const chosen = useUi((ui) => ui.missionPane);
  const savedShare = useUi((ui) => ui.chatShare);
  const [draggedShare, setDraggedShare] = useState<number | null>(null);
  const chatShare =
    draggedShare ??
    savedShare ??
    (workFirst ? CHAT_SHARE_WORK_FIRST : CHAT_SHARE);
  const shown = work ? (chosen ?? (workFirst ? 'work' : 'chat')) : 'chat';
  const workShown = useWorkBesideChat(opensWork);
  const besideChat = Boolean(work) && workShown;
  const paneClass = (pane: MissionPane) =>
    cn(
      'min-h-0 min-w-0 flex-col @4xl:flex',
      shown === pane ? 'flex' : 'hidden',
    );
  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      {work ? (
        <div className="flex gap-1 border-b border-border-1 px-3 py-1.5 @4xl:hidden">
          {PANES.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={shown === id}
              className="cursor-pointer rounded-md border-0 bg-transparent px-2.5 py-1 text-sm text-fg-2 aria-pressed:bg-active aria-pressed:text-fg-1"
              onClick={() => setUi({ missionPane: id })}
            >
              {id === 'chat' ? 'Chat' : workLabel}
            </button>
          ))}
        </div>
      ) : null}
      <div
        className={cn(
          'grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)]',
          besideChat &&
            '@4xl:grid-cols-[clamp(var(--min-pane),var(--chat-share),100%-var(--min-pane))_minmax(0,1fr)]',
        )}
        style={
          {
            '--chat-share': `${chatShare * 100}%`,
            '--min-pane': `${MIN_PANE_WIDTH}px`,
          } as CSSProperties
        }
      >
        <section aria-label="Chat" className={paneClass('chat')}>
          {chat}
        </section>
        {work ? (
          <section
            aria-label={workLabel}
            data-mission-work
            className={cn(
              paneClass('work'),
              'relative @4xl:border-l @4xl:border-border-1',
              !workShown && '@4xl:hidden',
            )}
          >
            <SplitHandle
              share={chatShare}
              onDrag={setDraggedShare}
              onChange={(share) => {
                setDraggedShare(null);
                setUi({ chatShare: share });
              }}
            />
            {work}
          </section>
        ) : null}
      </div>
    </div>
  );
}
