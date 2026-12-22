import { Button, Select } from '../../design-system';
import type { AppState, EditorId, Settings } from '../../shared/model';
import { api } from '../bridge';
import { toast } from '../ui/toast';
import { Row, update, useRowText } from './controls';

const DEFAULT_SOUND_NAME = 'Glass, the macOS sound';

function fileName(path: string): string {
  return path.split('/').pop() ?? '';
}

export function SoundFileRow({ state }: { state: AppState }) {
  const { label } = useRowText('notificationSoundFile');
  const soundFile = state.settings.notificationSoundFile;
  return (
    <Row
      title={label}
      description={`Plays ${fileName(soundFile) || DEFAULT_SOUND_NAME}. Choose an MP3, M4A, WAV or AIFF file to play instead.`}
    >
      <div className="flex items-center gap-2">
        {soundFile ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => update({ notificationSoundFile: '' })}
          >
            Use default
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void api.chooseNotificationSound()}
        >
          Choose…
        </Button>
      </div>
    </Row>
  );
}

type SoundChoice = 'glass' | 'file' | 'off' | 'choose';

const SOUND_PATCHES: Record<
  Exclude<SoundChoice, 'choose'>,
  Partial<Settings>
> = {
  glass: { notificationSound: true, notificationSoundFile: '' },
  file: { notificationSound: true },
  off: { notificationSound: false },
};

async function chooseSound(choice: SoundChoice, currentFile: string) {
  if (choice !== 'choose') return update(SOUND_PATCHES[choice]);
  await api.chooseNotificationSound();
  const { settings } = await api.getState();
  if (settings.notificationSoundFile !== currentFile)
    update({ notificationSound: true });
}

export function SoundMenuRow({ state }: { state: AppState }) {
  const { label, description } = useRowText('notificationSound');
  const { notificationSound, notificationSoundFile: file } = state.settings;
  const options: { value: SoundChoice; label: string }[] = [
    { value: 'glass', label: 'Glass' },
    ...(file ? [{ value: 'file' as const, label: fileName(file) }] : []),
    { value: 'off', label: 'Off' },
    { value: 'choose', label: 'Choose a file…' },
  ];
  const playing: SoundChoice = file ? 'file' : 'glass';
  return (
    <Row title={label} description={description}>
      <Select
        ariaLabel={label}
        className="w-56"
        options={options}
        value={notificationSound ? playing : 'off'}
        onChange={(choice) => void chooseSound(choice as SoundChoice, file)}
      />
    </Row>
  );
}

export function EditorRow({ state }: { state: AppState }) {
  const { label, description } = useRowText('editor');
  return (
    <Row title={label} description={description}>
      <Select
        ariaLabel={label}
        className="w-48"
        options={state.editors.map((editor) => ({
          value: editor.id,
          label: editor.label,
        }))}
        value={state.settings.editor}
        onChange={(editor) => update({ editor: editor as EditorId })}
      />
    </Row>
  );
}

function importSummary(imported: { repos: number; settings: number }) {
  const { repos, settings } = imported;
  const parts = [
    repos
      ? `${repos} ${repos === 1 ? 'repository' : 'repositories'} added`
      : '',
    settings ? `${settings} setting${settings === 1 ? '' : 's'} updated` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Nothing to import';
}

export async function importFromConductor() {
  toast(importSummary(await api.importFromConductor()), 'success');
}

export function ImportConductorRow() {
  const { label, description } = useRowText('importConductor');
  return (
    <Row title={label} description={description}>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => void importFromConductor()}
      >
        Import
      </Button>
    </Row>
  );
}
