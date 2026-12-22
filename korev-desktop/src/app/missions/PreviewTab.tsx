import type { ReactNode } from 'react';
import { Button, LoadingRing, Switch } from '../../design-system';
import type { AppState, Workspace } from '../../shared/model';
import { openSettings } from '../actions';
import { Artifacts } from '../GitPanel';
import {
  OpenButton,
  RunButton,
  toggleSpotlight,
  useWorkspaceConfig,
} from '../TerminalPanel';
import { useUi } from '../ui-store';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="flex-none border-b border-border-1 px-5 py-4"
    >
      <h2 className="m-0 mb-2 text-sm font-semibold text-fg-1">{title}</h2>
      {children}
    </section>
  );
}

function RunSection({
  state,
  workspace,
}: {
  state: AppState;
  workspace: Workspace;
}) {
  const config = useWorkspaceConfig(workspace);
  const selectedId = useUi((ui) => ui.workspaces[workspace.id]?.runScriptId);
  const running = state.runningTerminals.includes(`${workspace.id}:run`);
  const url = state.runtime[workspace.id]?.runUrl;
  const scripts = config?.runScripts ?? [];
  const script =
    scripts.find(({ id }) => id === selectedId) ??
    scripts.find(({ isDefault }) => isDefault);
  if (config && !scripts.length)
    return (
      <Section title="Run it">
        <div className="flex items-center gap-3 text-sm text-fg-2">
          <span className="flex-1">This repository has no run script.</span>
          <Button
            size="sm"
            icon="plus"
            onClick={() => openSettings(`repo:${workspace.repoId}`)}
          >
            Add run script
          </Button>
        </div>
      </Section>
    );
  return (
    <Section title="Run it">
      <div className="flex items-center gap-2 text-sm text-fg-2">
        {running ? <LoadingRing size={14} /> : null}
        <span className="min-w-0 flex-1 truncate font-mono text-xs">
          {running ? (url ?? 'Starting') : script?.command}
        </span>
        <OpenButton state={state} workspace={workspace} config={config} />
        <RunButton state={state} workspace={workspace} config={config} />
      </div>
    </Section>
  );
}

function SpotlightSection({
  state,
  workspace,
}: {
  state: AppState;
  workspace: Workspace;
}) {
  const config = useWorkspaceConfig(workspace);
  const repo = state.repos.find((entry) => entry.id === workspace.repoId);
  if (!repo || !config?.spotlightTesting) return null;
  return (
    <Section title="Try it in your own checkout">
      <div className="flex items-center gap-3 text-sm text-fg-2">
        <span className="flex-1">
          Spotlight copies this work into your checkout while it is on.
        </span>
        <Switch
          label="Spotlight"
          checked={state.spotlights[repo.id] === workspace.id}
          onChange={() => void toggleSpotlight(state, workspace, repo)}
        />
      </div>
    </Section>
  );
}

export function PreviewTab(props: { state: AppState; workspace: Workspace }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <RunSection {...props} />
      <SpotlightSection {...props} />
      <h2 className="m-0 px-5 pt-4 pb-1 text-sm font-semibold text-fg-1">
        Made by the agent
      </h2>
      <Artifacts workspace={props.workspace} />
    </div>
  );
}
