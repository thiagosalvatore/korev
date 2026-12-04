import { useMemo } from 'react';
import { Button, cn, Icon, IconButton } from '../../design-system';
import { BRIEFING_RATES } from '../../shared/briefingPlayer';
import { briefingTrack, type Briefing } from '../../shared/explainer';
import { useBriefingPlayer } from './speech';

const WORDS_PER_MINUTE = 160;

function minutesToListen(text: string, rate: number): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE / rate));
}

function nextRate(rate: number): number {
  const index = BRIEFING_RATES.findIndex((entry) => entry === rate);
  return BRIEFING_RATES[(index + 1) % BRIEFING_RATES.length];
}

export function BriefingPlayer({ briefing }: { briefing: Briefing }) {
  const tracks = useMemo(() => briefingTrack(briefing), [briefing]);
  const { player, state } = useBriefingPlayer(tracks, briefing.language);
  const minutes = minutesToListen(
    tracks.map((track) => track.text).join(' '),
    state.rate,
  );

  function listenFrom(track: number) {
    player.jump(track);
    player.play();
  }

  return (
    <section
      aria-label="Audio briefing"
      className="flex flex-col gap-3 rounded-lg border border-border-1 bg-surface p-4"
    >
      <div className="flex items-center gap-2">
        <Icon name="headphones" size={15} className="text-fg-3" />
        <h2 className="m-0 type-h3 text-fg-1">Listen</h2>
        <span className="text-xs text-fg-3">About {minutes} min</span>
        <span className="flex-1" />
        <IconButton
          icon="skip-back"
          label="Previous chapter"
          size="sm"
          onClick={player.previous}
        />
        <Button
          size="sm"
          variant="primary"
          icon={state.playing ? 'pause' : 'play'}
          onClick={state.playing ? player.pause : player.play}
        >
          {state.playing ? 'Pause' : 'Play'}
        </Button>
        <IconButton
          icon="skip-forward"
          label="Next chapter"
          size="sm"
          onClick={player.next}
        />
        <Button
          size="sm"
          variant="ghost"
          aria-label="Speed"
          onClick={() => player.setRate(nextRate(state.rate))}
        >
          {state.rate}×
        </Button>
      </div>
      <ol className="m-0 flex list-none flex-col gap-0.5 p-0">
        {tracks.map((track, index) => {
          const current = index === state.track;
          return (
            <li key={index}>
              <button
                type="button"
                aria-current={current ? 'step' : undefined}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-3 rounded-md border-0 px-2 py-1.5 text-left text-sm hover:bg-hover',
                  current ? 'bg-active text-fg-1' : 'bg-transparent text-fg-2',
                )}
                onClick={() => listenFrom(index)}
              >
                <span className="flex size-[18px] flex-none items-center justify-center rounded-full bg-inset text-2xs font-semibold text-fg-2">
                  {current && state.playing ? (
                    <Icon name="audio-lines" size={11} />
                  ) : (
                    index + 1
                  )}
                </span>
                <span className="flex-1">{track.title}</span>
                {track.file ? (
                  <span className="font-mono text-xs text-fg-3">
                    {track.file}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
