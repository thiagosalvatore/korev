import { useMemo } from 'react';
import { Button, cn, Icon, IconButton } from '../../design-system';
import { api } from '../bridge';
import {
  minutesToListen,
  nextRate,
  VOICE_SETTINGS_URL,
} from '../../shared/briefingPlayer';
import { briefingTrack, type Briefing } from '../../shared/explainer';
import { languageName, useBriefingPlayer, useHasNaturalVoice } from './speech';

function NaturalVoiceHint({ language }: { language: string }) {
  if (useHasNaturalVoice(language)) return null;
  return (
    <div className="flex items-center gap-2.5 rounded-md bg-active px-3 py-2 text-sm text-fg-2">
      <span className="flex-1">
        Only a basic {languageName(language)} voice is installed. Download an
        Enhanced or Premium voice to make the briefing sound natural.
      </span>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => void api.openExternal(VOICE_SETTINGS_URL)}
      >
        Open System Settings
      </Button>
    </div>
  );
}

export function BriefingPlayer({
  sessionId,
  title,
  briefing,
}: {
  sessionId: string;
  title: string;
  briefing: Briefing;
}) {
  const tracks = useMemo(() => briefingTrack(briefing), [briefing]);
  const { player, state } = useBriefingPlayer(
    sessionId,
    title,
    tracks,
    briefing.language,
  );
  const minutes = minutesToListen(tracks, state.rate);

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
      {briefing.language ? (
        <NaturalVoiceHint language={briefing.language} />
      ) : null}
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
