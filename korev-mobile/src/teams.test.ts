import { describe, expect, it } from 'vitest';
import {
  autoTeam,
  soloTeam,
  type TeamEntry,
} from '../../korev-desktop/src/shared/teams';
import { demoWorld } from './demoContent';
import { pickedTeam, teamsForRepos } from './teams';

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
  it('uses your choice, then the team in Settings, then Auto', () => {
    const inSettings = { ...settings, defaultTeam: 'night' };
    expect(pickedTeam(teams, 'api', inSettings)?.id).toBe('api');
    expect(pickedTeam([auto, night], 'api', inSettings)?.id).toBe('night');
    expect(pickedTeam([auto], null, inSettings)?.id).toBe('auto');
    expect(pickedTeam([], null, settings)).toBeUndefined();
  });
});
