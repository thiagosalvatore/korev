import { useSyncExternalStore } from 'react';
import { cn, Icon, IconButton } from '../../design-system';
import type { AppState } from '../../shared/model';
import { openExplanation } from '../actions';
import {
  stopBriefing,
  useBriefingShown,
  useNowPlaying,
  type NowPlaying as Playing,
} from './speech';

type Placement = 'sidebar' | 'floating';

const PLACEMENT_CLASS: Record<Placement, string> = {
  sidebar: 'mx-2 mb-2 border border-border-1 bg-app',
  floating: 'fixed bottom-4 left-4 z-200 max-w-80 bg-raised shadow-pop',
};

function NowPlayingPill({
  state,
  playing,
  placement,
}: {
  state: AppState;
  playing: Playing;
  placement: Placement;
}) {
  const { player, tracks, title, sessionId } = playing;
  const position = useSyncExternalStore(player.subscribe, player.state);
  const shown = useBriefingShown(sessionId);
  const started =
    position.playing || position.track > 0 || position.sentence > 0;
  if (shown || !started) return null;
  return (
    <section
      aria-label="Now playing"
      className={cn(
        'flex flex-none items-center gap-2 rounded-lg py-1.5 pr-1.5 pl-3',
        PLACEMENT_CLASS[placement],
      )}
    >
      <Icon name="headphones" size={14} className="flex-none text-fg-3" />
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer flex-col border-0 bg-transparent p-0 text-left"
        onClick={() => openExplanation(state, sessionId)}
      >
        <span className="truncate text-sm text-fg-1">{title}</span>
        <span className="truncate text-xs text-fg-3">
          {tracks[position.track]?.title}
        </span>
      </button>
      <IconButton
        icon={position.playing ? 'pause' : 'play'}
        label={position.playing ? 'Pause' : 'Play'}
        size="sm"
        onClick={position.playing ? player.pause : player.play}
      />
      <IconButton icon="square" label="Stop" size="sm" onClick={stopBriefing} />
    </section>
  );
}

export function NowPlaying({
  state,
  placement,
}: {
  state: AppState;
  placement: Placement;
}) {
  const playing = useNowPlaying();
  return playing ? (
    <NowPlayingPill state={state} playing={playing} placement={placement} />
  ) : null;
}
