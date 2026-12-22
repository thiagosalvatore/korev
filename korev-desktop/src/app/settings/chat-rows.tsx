import { useState } from 'react';
import { Button, cn, Input } from '../../design-system';
import {
  AGENT_KINDS,
  AGENT_LABELS,
  LOADOUT_SIZE,
  loadoutKey,
  type AppState,
  type DictationStatus,
} from '../../shared/model';
import { api } from '../bridge';
import { toast } from '../ui/toast';
import { BlockRow, Row, update, useRowText } from './controls';
import { EXTRA_ROWS } from './layout';

export function LoadoutEditor({ state }: { state: AppState }) {
  const { loadout } = state.settings;
  const options = AGENT_KINDS.flatMap((agent) =>
    (state.agents.find((entry) => entry.agent === agent)?.models ?? []).map(
      (model) => ({
        key: loadoutKey(agent, model.id),
        label: `${AGENT_LABELS[agent]} · ${model.label}`,
      }),
    ),
  );
  const toggle = (key: string) => {
    if (loadout.includes(key))
      return update({ loadout: loadout.filter((entry) => entry !== key) });
    if (loadout.length >= LOADOUT_SIZE)
      return toast(`A loadout holds up to ${LOADOUT_SIZE} models`);
    return update({ loadout: [...loadout, key] });
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const position = loadout.indexOf(option.key);
        return (
          <button
            key={option.key}
            type="button"
            aria-pressed={position !== -1}
            className={cn(
              'flex h-7 cursor-pointer items-center gap-1.5 rounded-sm border border-border-2 bg-raised px-2 text-xs text-fg-2 hover:border-border-strong',
              position !== -1 &&
                'border-accent-border bg-accent-subtle text-accent-text',
            )}
            onClick={() => toggle(option.key)}
          >
            {position !== -1 ? (
              <span className="font-mono">⌃⌘{position + 1}</span>
            ) : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function LoadoutRow({ state }: { state: AppState }) {
  const { label, description } = useRowText('loadout');
  return (
    <BlockRow title={label} description={description}>
      <LoadoutEditor state={state} />
    </BlockRow>
  );
}

export function SnippetsEditor({ state }: { state: AppState }) {
  const { snippets } = state.settings;
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const add = () => {
    update({ snippets: [...snippets, { name: name.trim(), text }] });
    setName('');
    setText('');
  };
  return (
    <>
      {snippets.map((snippet, index) => (
        <Row
          key={`${snippet.name}-${index}`}
          title={snippet.name}
          description={
            <span className="line-clamp-2 font-mono">{snippet.text}</span>
          }
        >
          <Button
            size="sm"
            variant="ghost"
            icon="trash-2"
            onClick={() =>
              update({
                snippets: snippets.filter((_, position) => position !== index),
              })
            }
          >
            Remove
          </Button>
        </Row>
      ))}
      <div className="flex flex-col gap-2 pt-2">
        <Input
          label="Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <textarea
          aria-label="Snippet text"
          value={text}
          rows={4}
          placeholder="Text to insert"
          className="resize-y rounded-sm border border-border-2 bg-inset px-2.5 py-2 font-mono text-xs text-fg-1 outline-none focus:border-accent-border"
          onChange={(event) => setText(event.target.value)}
        />
        <div>
          <Button
            size="sm"
            variant="primary"
            icon="plus"
            disabled={!name.trim() || !text.trim()}
            onClick={add}
          >
            Add snippet
          </Button>
        </div>
      </div>
    </>
  );
}

export function SnippetsRow({ state }: { state: AppState }) {
  const { label, description } = useRowText('snippets');
  return (
    <BlockRow title={label} description={description}>
      <SnippetsEditor state={state} />
    </BlockRow>
  );
}

function dictationDescription(dictation: DictationStatus): string {
  if (dictation.status === 'ready')
    return 'Downloaded. Speech is turned into text on this Mac, offline.';
  if (dictation.status === 'downloading')
    return `Downloading… ${dictation.progress}%`;
  if (dictation.status === 'failed')
    return `The download did not finish: ${dictation.error}`;
  return EXTRA_ROWS.voiceModel.description;
}

export function VoiceModelRow({ state }: { state: AppState }) {
  const { dictation } = state;
  const canDownload =
    dictation.status === 'missing' || dictation.status === 'failed';
  return (
    <Row
      title={EXTRA_ROWS.voiceModel.label}
      description={dictationDescription(dictation)}
    >
      <Button
        size="sm"
        variant="secondary"
        disabled={!canDownload}
        onClick={() => void api.prepareDictation()}
      >
        Download
      </Button>
    </Row>
  );
}
