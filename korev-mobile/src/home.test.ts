import { describe, expect, it } from 'vitest';
import { missions } from '../../korev-desktop/src/shared/missions';
import type { AppState } from '../../korev-desktop/src/shared/model';
import { demoWorld } from './demoContent';
import { homeSections, homeBadgeCount, openTarget, otherChats } from './home';

const NOW = Date.parse('2026-11-22T12:00:00Z');

function titles(state: AppState, query = '') {
  return Object.fromEntries(
    homeSections(state, query).map((section) => [
      section.label,
      section.missions.map((mission) => mission.title),
    ]),
  );
}

describe('homeSections', () => {
  const { state } = demoWorld(NOW);

  it('shows each mission once, in the section of what it needs next', () => {
    expect(titles(state)).toEqual({
      'Needs you': ['Reliable payments', 'Add billing page'],
      'Ready to merge': ['Speed up search'],
      'Your questions': ['How are sessions refreshed?'],
      Working: ['Fix login redirect'],
      Open: ['Session refresh', 'Dark mode settings'],
      Merged: ['Onboarding copy'],
    });
  });

  it('keeps a question that you read under your questions', () => {
    const read = {
      ...state,
      askChats: state.askChats.map((ask) => ({ ...ask, unread: false })),
    };
    expect(titles(read)['Your questions']).toEqual([
      'How are sessions refreshed?',
    ]);
  });

  it('finds a mission by a branch, a repository, a folder or a task', () => {
    const found = (query: string) => Object.values(titles(state, query)).flat();
    expect(found('webhook-retries')).toEqual(['Reliable payments']);
    expect(found('Document the retry')).toEqual(['Reliable payments']);
    expect(found('design')).toEqual(['Dark mode settings']);
    expect(found('acme-api')).toEqual([
      'Reliable payments',
      'Speed up search',
      'How are sessions refreshed?',
      'Session refresh',
    ]);
  });
});

describe('homeBadgeCount', () => {
  it('counts a mission once, however many things it needs', () => {
    expect(homeBadgeCount(demoWorld(NOW).state)).toBe(2);
  });
});

describe('otherChats', () => {
  it('lists the chats that are not missions, without automation runs', () => {
    const { state } = demoWorld(NOW);
    const [question] = state.askChats;
    const review = {
      ...question,
      id: 'review',
      reviewOf: 'https://github.com/acme/acme-api/pull/87',
    };
    const chats = otherChats({
      ...state,
      askChats: [...state.askChats, review],
    });
    expect(chats.map((ask) => ask.id)).toEqual(['review']);
  });
});

describe('openTarget', () => {
  const { state } = demoWorld(NOW);
  const target = (title: string) =>
    openTarget(missions(state).find((mission) => mission.title === title)!);

  it('opens the workspace that needs you, or the question', () => {
    expect(target('Add billing page')).toEqual({
      pathname: '/workspace/[id]',
      params: { id: 'demo-ws-billing' },
    });
    expect(target('How are sessions refreshed?')).toEqual({
      pathname: '/ask/[id]',
      params: { id: 'demo-ask-sessions' },
    });
  });

  it('opens a worker when the lead of a paused run is archived', () => {
    const [mission] = missions({
      ...state,
      workspaces: state.workspaces.map((workspace) =>
        workspace.id === 'demo-ws-payments'
          ? { ...workspace, archivedAt: '2026-11-22T11:00:00.000Z' }
          : workspace,
      ),
    }).filter(({ title }) => title === 'Reliable payments');
    expect(openTarget(mission)).toEqual({
      pathname: '/workspace/[id]',
      params: { id: 'demo-ws-webhooks' },
    });
  });

  it('opens nothing for a mission that waits for a slot', () => {
    const [queued] = missions({
      ...state,
      workspaces: [],
      askChats: [],
      unattendedQueue: [
        {
          id: 'queued',
          repoId: 'demo-repo-web',
          prompt: 'Update the footer',
        } as NonNullable<AppState['unattendedQueue']>[number],
      ],
    });
    expect(openTarget(queued)).toBeNull();
  });
});
