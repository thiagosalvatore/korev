import { describe, expect, it } from 'vitest';
import { allowedSettings, defaultSettings } from '../shared/settings-registry';
import { DEFAULT_AUTO_TEAM, ONE_AGENT_TEAM_ID } from '../shared/teams';
import { withoutOldSettings } from './old-settings';

const HOME = '/home';
const OPUS = { agent: 'claude', model: 'opus', effort: 'high' };
const GPT = { agent: 'codex', model: 'gpt-5', effort: 'high' };

const move = (changed: Record<string, unknown>) =>
  allowedSettings(
    withoutOldSettings({ ...defaultSettings(HOME), ...changed }),
    HOME,
  );

describe('withoutOldSettings', () => {
  it('leaves settings without old values as they are', () => {
    expect(move({})).toEqual(defaultSettings(HOME));
  });

  it('turns plan mode into an Auto team that always asks first', () => {
    const autoTeam = { ...DEFAULT_AUTO_TEAM, agents: 2 };
    expect(move({ defaultPlanMode: true, autoTeam })).toMatchObject({
      defaultPlanMode: false,
      autoTeam: { ...autoTeam, addAgents: 'always-ask' },
    });
  });

  it('turns plan mode into always asking when no Auto choices were saved yet', () => {
    expect(
      move({ defaultPlanMode: true, autoTeam: undefined }).autoTeam,
    ).toEqual({ ...DEFAULT_AUTO_TEAM, addAgents: 'always-ask' });
  });

  it('turns orchestration off into the One agent team', () => {
    expect(move({ orchestration: false })).toMatchObject({
      orchestration: true,
      defaultTeam: ONE_AGENT_TEAM_ID,
    });
  });

  it('keeps a team and an Auto choice that the person already picked', () => {
    const picked = {
      defaultTeam: 'personal:big.toml',
      autoTeam: { ...DEFAULT_AUTO_TEAM, addAgents: 'freely' },
    };
    expect(
      move({ ...picked, orchestration: false, defaultPlanMode: true }),
    ).toMatchObject(picked);
  });

  it('creates pull requests with Korev in place of Claude Ship', () => {
    expect(move({ createPrWith: 'claude-ship' }).createPrWith).toBe('korev');
  });

  it.each([
    ['the review model when both are set', OPUS, GPT, OPUS],
    ['the explain model when only that is set', null, GPT, GPT],
  ])('uses %s for both', (_, reviewModel, explainModel, expected) => {
    expect(move({ reviewModel, explainModel })).toMatchObject({
      reviewModel: expected,
      explainModel: expected,
    });
  });

  it('keeps the default agent, models and effort, which older phones read', () => {
    const lead = {
      defaultAgent: 'codex',
      defaultModels: { ...defaultSettings(HOME).defaultModels, codex: 'gpt-5' },
      defaultEffort: { ...defaultSettings(HOME).defaultEffort, codex: 'low' },
    };
    expect(move({ ...lead, defaultPlanMode: true })).toMatchObject(lead);
  });

  it('gives the same result when it runs again', () => {
    const once = move({
      defaultPlanMode: true,
      orchestration: false,
      createPrWith: 'claude-ship',
      explainModel: GPT,
    });
    expect(move({ ...once })).toEqual(once);
  });
});
