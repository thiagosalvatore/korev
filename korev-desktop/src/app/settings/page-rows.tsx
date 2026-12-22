import { useState, type ReactNode } from 'react';
import { Button, Dialog } from '../../design-system';
import type { AppState } from '../../shared/model';
import { TeamPicker } from '../missions/teams/TeamPicker';
import { ClaudeAccountsEditor, ClaudeAccountSelect } from './agent-rows';
import { LoadoutEditor, SnippetsEditor } from './chat-rows';
import { Row, update, useRowText } from './controls';
import type { RowId } from './layout';

export function DefaultTeamRow({ state }: { state: AppState }) {
  const { label, description } = useRowText('defaultTeam');
  return (
    <Row title={label} description={description}>
      <TeamPicker
        state={state}
        repoIds={state.repos.map((repo) => repo.id)}
        team={state.settings.defaultTeam}
        onChange={(defaultTeam) => update({ defaultTeam })}
      />
    </Row>
  );
}

function EditInDialogRow({
  id,
  control,
  children,
}: {
  id: RowId;
  control?: ReactNode;
  children: ReactNode;
}) {
  const { label, description } = useRowText(id);
  const [open, setOpen] = useState(false);
  return (
    <Row title={label} description={description}>
      <div className="flex items-center gap-2">
        {control}
        <Button
          size="sm"
          variant="secondary"
          aria-label={`Edit ${label.toLowerCase()}`}
          onClick={() => setOpen(true)}
        >
          Edit
        </Button>
      </div>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={label}
        description={description}
      >
        <div className="max-h-[55vh] overflow-y-auto">{children}</div>
      </Dialog>
    </Row>
  );
}

export function EditClaudeAccountsRow({ state }: { state: AppState }) {
  return (
    <EditInDialogRow
      id="claudeAccount"
      control={<ClaudeAccountSelect state={state} />}
    >
      <ClaudeAccountsEditor state={state} />
    </EditInDialogRow>
  );
}

export function FavouriteModelsRow({ state }: { state: AppState }) {
  return (
    <EditInDialogRow id="loadout">
      <LoadoutEditor state={state} />
    </EditInDialogRow>
  );
}

export function EditSnippetsRow({ state }: { state: AppState }) {
  return (
    <EditInDialogRow id="snippets">
      <SnippetsEditor state={state} />
    </EditInDialogRow>
  );
}
