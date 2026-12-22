import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from '../../design-system';
import { NO_DRAG } from '../layout';

export const MIN_PANE_WIDTH = 320;
const KEY_STEP = 0.02;
const KEY_DIRECTIONS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };

function splitBox(handle: HTMLElement): DOMRect {
  return (
    handle.parentElement?.parentElement ?? handle
  ).getBoundingClientRect();
}

function withRoomForBoth(share: number, width: number): number {
  const least = Math.min(MIN_PANE_WIDTH / width, 0.5);
  return Math.min(Math.max(share, least), 1 - least);
}

export function SplitHandle({
  share,
  onDrag,
  onChange,
}: {
  share: number;
  onDrag(share: number): void;
  onChange(share: number | null): void;
}) {
  const dragged = useRef<number | null>(null);

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget;
    if (!handle.hasPointerCapture(event.pointerId)) return;
    const { left, width } = splitBox(handle);
    dragged.current = withRoomForBoth((event.clientX - left) / width, width);
    onDrag(dragged.current);
  };

  const drop = () => {
    if (dragged.current === null) return;
    onChange(dragged.current);
    dragged.current = null;
  };

  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    const direction = KEY_DIRECTIONS[event.key];
    if (!direction) return;
    event.preventDefault();
    const { width } = splitBox(event.currentTarget);
    const shown = withRoomForBoth(share, width);
    onChange(withRoomForBoth(shown + direction * KEY_STEP, width));
  };

  return (
    <div
      role="separator"
      aria-label="Resize the panes"
      aria-orientation="vertical"
      aria-valuenow={Math.round(share * 100)}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      className={cn(
        NO_DRAG,
        'absolute inset-y-0 -left-px z-10 hidden w-2 cursor-col-resize touch-none outline-none select-none @4xl:block',
        'after:absolute after:inset-y-0 after:left-0 after:w-0.5 hover:after:bg-border-2 focus-visible:after:bg-accent active:after:bg-accent',
      )}
      onPointerDown={(event) => {
        if (event.button === 0)
          event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={drag}
      onLostPointerCapture={drop}
      onDoubleClick={() => onChange(null)}
      onKeyDown={step}
    />
  );
}
