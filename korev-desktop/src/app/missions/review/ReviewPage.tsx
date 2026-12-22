import { useState } from 'react';
import {
  Button,
  Dialog,
  ErrorState,
  IconButton,
  Spinner,
  Tabs,
} from '../../../design-system';
import type { ExplainerRef } from '../../../shared/explainer';
import type { Mission } from '../../../shared/missions';
import type { AppState, AskChat } from '../../../shared/model';
import { api } from '../../bridge';
import { updateExplainer, useExplainer } from '../../explainer/ExplainerView';
import { NO_DRAG } from '../../layout';
import { SettingRow } from '../../settings/controls';
import { BriefingLanguageRow } from '../../settings/pull-request-rows';
import { reportFailure } from '../../ui/toast';
import { openMission } from '../navigation';
import { Page } from '../Page';
import { MissionActions } from './MissionActions';
import { ReviewByFile } from './ReviewByFile';
import { ReviewByStep } from './ReviewByStep';

export interface ReviewPageProps {
  state: AppState;
  mission: Mission;
}

type ReviewMode = 'step' | 'file';

const MODES: { id: ReviewMode; label: string }[] = [
  { id: 'step', label: 'By step' },
  { id: 'file', label: 'By file' },
];

type Explained = AskChat & { session: { explainer: ExplainerRef } };

function explanationOf(state: AppState, mission: Mission) {
  return state.askChats.findLast((ask): ask is Explained => {
    const target = ask.session.explainer?.target;
    return target?.kind === 'mission' && target.missionId === mission.id;
  });
}

function BriefingSettings({ state }: { state: AppState }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton
        icon="settings-2"
        label="Audio briefing settings"
        size="sm"
        className={NO_DRAG}
        onClick={() => setOpen(true)}
      />
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Audio briefing"
        description="Korev uses these the next time an agent explains a change."
      >
        <SettingRow name="briefingFocus" settings={state.settings} />
        <BriefingLanguageRow state={state} />
      </Dialog>
    </>
  );
}

function NotExplained({ mission }: { mission: Mission }) {
  const [starting, setStarting] = useState(false);
  const explain = async () => {
    setStarting(true);
    const started = await api.startExplainer({
      kind: 'mission',
      missionId: mission.id,
    });
    setStarting(false);
    reportFailure(started);
  };
  return (
    <div className="flex max-w-md flex-col items-start gap-3 p-6">
      <h2 className="m-0 type-h3 text-fg-1">Understand it step by step</h2>
      <p className="m-0 text-sm text-fg-2">
        An agent reads the whole change and walks you through it, across every
        repository. You also get a briefing that you can listen to.
      </p>
      <Button
        variant="primary"
        icon="book-open"
        disabled={starting}
        onClick={explain}
      >
        Explain this change
      </Button>
    </div>
  );
}

function Explanation({
  state,
  mission,
  ask,
  onShowFiles,
}: ReviewPageProps & { ask: Explained; onShowFiles: () => void }) {
  const { id, explainer: ref } = ask.session;
  const stats = mission.workspaces.map(
    (workspace) => state.runtime[workspace.id]?.stats,
  );
  const explainer = useExplainer(id, ref, JSON.stringify(stats));
  if (!explainer) return <Spinner />;
  if (explainer.content)
    return (
      <ReviewByStep
        state={state}
        mission={mission}
        sessionId={id}
        explainer={explainer}
        content={explainer.content}
        onShowFiles={onShowFiles}
      />
    );
  if (ref.status === 'failed')
    return (
      <ErrorState
        title="Korev could not build the explanation"
        detail={ref.error ?? ''}
        onRetry={() => updateExplainer(id)}
        className="pt-[12vh]"
      />
    );
  return (
    <div
      role="status"
      className="flex flex-col items-center gap-3 pt-[12vh] text-center"
    >
      <Spinner />
      <p className="m-0 type-h3 text-fg-1">An agent reads the change</p>
      <p className="m-0 text-sm text-fg-3">
        This takes a few minutes. You can already read it file by file.
      </p>
      <Button size="sm" onClick={onShowFiles}>
        Review by file
      </Button>
    </div>
  );
}

export function ReviewPage({ state, mission }: ReviewPageProps) {
  const ask = explanationOf(state, mission);
  const [mode, setMode] = useState<ReviewMode>(ask ? 'step' : 'file');
  const byStep = mode === 'step';
  const showFiles = () => setMode('file');
  return (
    <Page
      title={`Review: ${mission.title}`}
      actions={
        <>
          {byStep ? <BriefingSettings state={state} /> : null}
          <Tabs
            tabs={MODES}
            value={mode}
            onChange={(id) => setMode(id as ReviewMode)}
            variant="pill"
            className={NO_DRAG}
          />
          <Button
            size="sm"
            variant="ghost"
            className={NO_DRAG}
            onClick={() => openMission(mission.id)}
          >
            Back to mission
          </Button>
          <MissionActions state={state} mission={mission} />
        </>
      }
    >
      {byStep && ask ? (
        <Explanation
          state={state}
          mission={mission}
          ask={ask}
          onShowFiles={showFiles}
        />
      ) : null}
      {byStep && !ask ? <NotExplained mission={mission} /> : null}
      {byStep ? null : <ReviewByFile state={state} mission={mission} />}
    </Page>
  );
}
