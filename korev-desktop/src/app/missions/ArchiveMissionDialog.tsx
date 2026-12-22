import { useCallback } from 'react';
import { Button, Dialog } from '../../design-system';
import type { Mission } from '../../shared/missions';
import type { AppState } from '../../shared/model';
import { archiveMission } from '../actions';
import { setUi, useUi } from '../ui-store';

function workingAgents(state: AppState, mission: Mission): number {
  return mission.workspaces
    .flatMap((workspace) => workspace.sessions)
    .filter((session) => state.runningSessions.includes(session.id)).length;
}

function consequences(working: number): string {
  const agents = working === 1 ? '1 agent stops' : `${working} agents stop`;
  return [
    working ? `${agents} working.` : null,
    'Work that is not merged stays on its branch.',
    'You can reopen the mission with the same chats and tasks.',
  ]
    .filter(Boolean)
    .join(' ');
}

export function ArchiveMissionDialog({
  state,
  mission,
}: {
  state: AppState;
  mission: Mission;
}) {
  const open = useUi((ui) => ui.archivingMission);
  const close = useCallback(() => setUi({ archivingMission: false }), []);
  return (
    <Dialog
      open={open}
      onClose={close}
      title={`Archive ${mission.title}?`}
      description={consequences(workingAgents(state, mission))}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="primary"
            autoFocus
            onClick={() => {
              close();
              void archiveMission(mission);
            }}
          >
            Archive
          </Button>
        </>
      }
    />
  );
}
