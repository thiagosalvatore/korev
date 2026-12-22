import type { Mission } from '../../shared/missions';
import type { AppState } from '../../shared/model';
import { ChatAndWork } from './ChatAndWork';
import { NotBuiltYet, Page } from './Page';
import { MissionActions } from './review/MissionActions';

export interface MissionPageProps {
  state: AppState;
  mission: Mission;
  shownWorkspaceId: string;
}

export function MissionPage({ state, mission }: MissionPageProps) {
  return (
    <Page
      title={mission.title}
      actions={<MissionActions state={state} mission={mission} />}
    >
      <ChatAndWork chat={<NotBuiltYet />} work={<NotBuiltYet />} />
    </Page>
  );
}

export function MissionGone() {
  return (
    <Page title="Mission">
      <p className="m-0 p-5 text-sm text-fg-3">This mission is gone.</p>
    </Page>
  );
}
