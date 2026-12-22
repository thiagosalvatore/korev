import { describe, expect, it } from 'vitest';
import type { Settings } from '../../korev-desktop/src/shared/model';
import {
  autoTeam,
  soloTeam,
  type TeamEntry,
} from '../../korev-desktop/src/shared/teams';
import { demoWorld } from './demoContent';
import { leadChoice, pickedTeam, teamsForRepos } from './teams';

const { settings } = demoWorld(Date.now()).state;

function entry(id: string, patch: Partial<TeamEntry> = {}): TeamEntry {
  return {
    id,
    source: 'built-in',
    repoId: null,
    file: null,
    name: id,
    team: soloTeam(settings),
    problem: null,
    ...patch,
  };
}

const auto = entry('auto', { team: autoTeam(settings) });
const night = entry('night', { source: 'personal' });
const ofApi = entry('api', { source: 'repo', repoId: 'api' });
const broken = entry('broken', { team: null });
const teams = [auto, night, ofApi, broken];
const ids = (list: TeamEntry[]) => list.map(({ id }) => id);

describe('teamsForRepos', () => {
  it('leaves out broken teams and the teams of other repositories', () => {
    expect(ids(teamsForRepos(teams, ['web']))).toEqual(['auto', 'night']);
    expect(ids(teamsForRepos(teams, ['web', 'api']))).toEqual([
      'auto',
      'night',
      'api',
    ]);
  });
});

describe('pickedTeam', () => {
  const inSettings = { ...settings, defaultTeam: 'night' };
  const picked = (list: TeamEntry[], chosenId: string | null) =>
    pickedTeam(list, ['api'], chosenId, inSettings)?.id;

  it('uses your choice, then the team in Settings, then Auto', () => {
    expect(picked(teams, 'api')).toBe('api');
    expect(picked([auto, night], 'api')).toBe('night');
    expect(picked([auto], null)).toBe('auto');
    expect(picked([], null)).toBeUndefined();
  });

  it('shows the team of the repository when yours has the same name', () => {
    const nightOfApi = { ...ofApi, id: 'api-night', name: 'night' };
    expect(picked([auto, night, nightOfApi], null)).toBe('api-night');
    expect(picked([auto, night, { ...nightOfApi, team: null }], null)).toBe(
      'auto',
    );
  });
});

describe('leadChoice', () => {
  it('uses the default agent on an older Mac without team settings', () => {
    const { autoTeam: _, ...olderSettings } = settings;
    expect(leadChoice(olderSettings as Settings)).toEqual({
      agent: settings.defaultAgent,
      model: settings.defaultModels[settings.defaultAgent],
      effort: settings.defaultEffort[settings.defaultAgent],
    });
  });
});
