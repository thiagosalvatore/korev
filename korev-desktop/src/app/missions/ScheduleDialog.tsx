import { useState } from 'react';
import { Button, Dialog, Input } from '../../design-system';
import { NO_REPOSITORY } from '../../shared/format';
import type { AppState, AutomationDraft } from '../../shared/model';
import { scheduleError } from '../../shared/schedule';
import { DEFAULT_TEAM_ID } from '../../shared/teams';
import { PROMPT_TEXTAREA_CLASS } from '../AutomationsPage';
import { api } from '../bridge';
import { RepoPicker } from '../RepoPicker';
import { ScheduleField } from '../ScheduleField';
import { reportSendError } from '../ui/toast';
import { TeamPicker } from './teams/TeamPicker';

const DIALOG_WIDTH_PX = 600;
const EXAMPLE_PROMPT =
  'Check my repositories for outdated dependencies that have security fixes. For each one, update it and run the tests.';

export interface EditedSchedule {
  automationId: string | null;
  draft: AutomationDraft;
}

function DeleteFooter({
  automationId,
  onKeep,
  onDeleted,
}: {
  automationId: string;
  onKeep: () => void;
  onDeleted: () => void;
}) {
  return (
    <>
      <span className="flex-1 self-center text-xs text-fg-2">
        This also deletes the chats of its runs. The missions stay.
      </span>
      <Button size="sm" variant="ghost" onClick={onKeep}>
        Keep it
      </Button>
      <Button
        size="sm"
        variant="danger"
        onClick={() =>
          api
            .deleteAutomation(automationId)
            .then(onDeleted, (error: unknown) => void reportSendError(error))
        }
      >
        Delete it
      </Button>
    </>
  );
}

export function ScheduleDialog({
  state,
  edited: { automationId, draft: initial },
  onClose,
}: {
  state: AppState;
  edited: EditedSchedule;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [deleting, setDeleting] = useState(false);
  const change = (patch: Partial<AutomationDraft>) =>
    setDraft((current) => ({ ...current, ...patch }));
  const valid =
    draft.name.trim() && draft.prompt.trim() && !scheduleError(draft.schedule);
  const { name, prompt, schedule, repoIds, team } = draft;

  function save() {
    const saved = {
      name,
      prompt,
      schedule,
      repoIds,
      team: team ?? DEFAULT_TEAM_ID,
      unattended: true,
    };
    const request = automationId
      ? api.updateAutomation(automationId, saved)
      : api.createAutomation({ ...saved, enabled: true });
    return request.then(
      onClose,
      (error: unknown) => void reportSendError(error),
    );
  }

  return (
    <Dialog
      open
      width={`min(${DIALOG_WIDTH_PX}px, calc(100vw - 32px))`}
      title={automationId ? initial.name : 'New scheduled mission'}
      onClose={draft === initial ? onClose : undefined}
      footer={
        deleting && automationId ? (
          <DeleteFooter
            automationId={automationId}
            onKeep={() => setDeleting(false)}
            onDeleted={onClose}
          />
        ) : (
          <>
            {automationId ? (
              <Button
                size="sm"
                variant="ghost"
                className="mr-auto"
                onClick={() => setDeleting(true)}
              >
                Delete
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!valid}
              onClick={save}
            >
              {automationId ? 'Save' : 'Schedule it'}
            </Button>
          </>
        )
      }
    >
      <div className="-mx-1 flex max-h-[calc(86vh-150px)] flex-col gap-3 overflow-y-auto px-1">
        <Input
          label="Name"
          value={name}
          placeholder="Dependency updates"
          onChange={(event) => change({ name: event.target.value })}
        />
        <label className="flex flex-col gap-1.5">
          <span className="type-label text-fg-2">What should it do?</span>
          <textarea
            value={prompt}
            rows={3}
            placeholder={EXAMPLE_PROMPT}
            className={PROMPT_TEXTAREA_CLASS}
            onChange={(event) => change({ prompt: event.target.value })}
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <RepoPicker
            state={state}
            selected={repoIds}
            emptyLabel={NO_REPOSITORY}
            onChange={(next) => change({ repoIds: next })}
          />
          <TeamPicker
            state={state}
            repoIds={repoIds}
            team={team ?? null}
            onChange={(next) => change({ team: next ?? undefined })}
          />
        </div>
        <ScheduleField
          schedule={schedule}
          onChange={(next) => change({ schedule: next })}
        />
        {automationId && !initial.unattended ? (
          <p className="m-0 text-xs text-fg-3">
            Until now, its missions waited for you. After you save, they work
            alone and open a draft pull request.
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
