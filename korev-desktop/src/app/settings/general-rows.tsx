import { Button, Select } from '../../design-system';
import type { AppState, EditorId } from '../../shared/model';
import { settingRow } from '../../shared/settings-registry';
import { api } from '../bridge';
import { toast } from '../ui/toast';
import { Row, update } from './controls';
import { EXTRA_ROWS } from './layout';

const DEFAULT_SOUND_NAME = 'Glass, the macOS sound';

function fileName(path: string): string {
  return path.split('/').pop() ?? '';
}

export function SoundFileRow({ state }: { state: AppState }) {
  const { label } = settingRow('notificationSoundFile');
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

export function EditorRow({ state }: { state: AppState }) {
  const { label, description } = settingRow('editor');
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

async function importFromConductor() {
  toast(importSummary(await api.importFromConductor()), 'success');
}

export function ImportConductorRow() {
  const { label, description } = EXTRA_ROWS.importConductor;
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
