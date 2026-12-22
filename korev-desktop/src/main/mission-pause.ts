import { missionPause, missionWorkspaces } from '../shared/missions';
import type { MissionPause, PauseReason, Result } from '../shared/model';
import type { Chats } from './chats';
import type { Context } from './context';
import type { Workflow } from './workflow';

export const PAUSED_MESSAGE = 'This mission is paused. Resume it first.';
const CONTINUE_PROMPT =
  'This mission was paused and continues now. Continue where you left off.';

export interface MissionPauses {
  pause(workspaceId: string, by: PauseReason): Promise<Result>;
  resume(workspaceId: string): Promise<Result>;
  isPaused(workspaceId: string): boolean;
  wasStopped(sessionId: string): boolean;
  forgetChat(sessionId: string): void;
  handOver(workspaceId: string): void;
  clear(workspaceIds: string[]): void;
  turnFinished(sessionId: string): void;
}

export function createMissionPauses(
  ctx: Context,
  chats: Pick<Chats, 'pauseTurn' | 'turnEnded' | 'continueHeld'>,
  workflow: () => Pick<Workflow, 'holdChecks' | 'continueChecks'>,
): MissionPauses {
  const { state } = ctx.store;

  function openWorkspaces(workspaceId: string) {
    return missionWorkspaces(state, workspaceId).filter(
      (workspace) => !workspace.archivedAt,
    );
  }

  function saveAndEmit() {
    ctx.store.save();
    ctx.emitState();
  }

  return {
    isPaused: (workspaceId) => missionPause(state, workspaceId) !== null,
    wasStopped: (sessionId) =>
      state.workspaces.some(({ pause }) => pause?.stopped.includes(sessionId)),
    forgetChat(sessionId) {
      for (const { pause } of state.workspaces)
        if (pause)
          pause.stopped = pause.stopped.filter((id) => id !== sessionId);
    },
    handOver(workspaceId) {
      const { pause } = ctx.workspace(workspaceId);
      const next = missionWorkspaces(state, workspaceId).find(
        ({ id }) => id !== workspaceId,
      );
      if (!pause || !next) return;
      next.pause = pause;
      delete ctx.workspace(workspaceId).pause;
    },
    clear(workspaceIds) {
      for (const id of workspaceIds) delete ctx.workspace(id).pause;
    },
    turnFinished(sessionId) {
      for (const { pause } of state.workspaces)
        if (pause)
          pause.waiting = pause.waiting.filter((id) => id !== sessionId);
    },
    async pause(workspaceId, by) {
      const open = openWorkspaces(workspaceId);
      if (!open.length) return { ok: false, message: 'Mission is archived' };
      if (missionPause(state, workspaceId))
        return { ok: true, value: undefined };
      const [oldest] = missionWorkspaces(state, workspaceId);
      const pause: MissionPause = {
        by,
        at: ctx.deps.now().toISOString(),
        stopped: [],
        waiting: [],
      };
      oldest.pause = pause;
      for (const { id } of open.flatMap(({ sessions }) => sessions)) {
        const turn = chats.pauseTurn(id);
        if (turn) pause[turn].push(id);
      }
      for (const { id } of open) workflow().holdChecks(id);
      saveAndEmit();
      return { ok: true, value: undefined };
    },
    async resume(workspaceId) {
      const pause = missionPause(state, workspaceId);
      if (!pause) return { ok: true, value: undefined };
      await Promise.all(pause.stopped.map(chats.turnEnded));
      const holder = state.workspaces.find((entry) => entry.pause === pause);
      if (!holder) return { ok: true, value: undefined };
      delete holder.pause;
      saveAndEmit();
      const open = openWorkspaces(workspaceId);
      await Promise.allSettled(
        open
          .flatMap(({ sessions }) => sessions)
          .map(({ id }) =>
            chats.continueHeld(
              id,
              pause.stopped.includes(id) ? CONTINUE_PROMPT : null,
            ),
          ),
      );
      for (const { id } of open) workflow().continueChecks(id);
      return { ok: true, value: undefined };
    },
  };
}
