import { parse, stringify } from 'smol-toml';
import { describe, expect, it } from 'vitest';
import type { RepoConfig } from './model';
import type { Table } from './repo-settings';
import { defaultSettings } from './settings-registry';
import {
  autoTeam,
  copyOfTeam,
  countChanges,
  lineOfKey,
  loadout,
  soloTeam,
  stepsFor,
  teamFromTable,
  teamToTable,
} from './teams';

const FEATURE = `
name = "Feature squad"

[lead]
agent = "claude"
model = "opus"
effort = "high"

[[roles]]
id = "reviewer"
agent = "codex"
model = "gpt-5.5"
joins = "each-task"
can_edit = false
prompt = ".korev/roles/reviewer.md"

[[checks]]
name = "bundle size"
run = "npm run size"
when = "before-pr"

[steps]
review = true
attempts = 4

[limits]
agents = 3
cost = 10
`;

const read = (source: string) => teamFromTable(parse(source) as Table);

describe('team files', () => {
  it('reads a team and fills in what the file leaves out', () => {
    expect(read(FEATURE)).toEqual({
      ok: true,
      value: {
        name: 'Feature squad',
        description: '',
        addAgents: 'ask',
        lead: { agent: 'claude', model: 'opus', effort: 'high', prompt: '' },
        roles: [
          {
            id: 'reviewer',
            agent: 'codex',
            model: 'gpt-5.5',
            effort: '',
            joins: 'each-task',
            canEdit: false,
            prompt: '.korev/roles/reviewer.md',
          },
        ],
        checks: [
          { name: 'bundle size', run: 'npm run size', when: 'before-pr' },
        ],
        steps: { checks: true, review: true, attempts: 4 },
        limits: { agents: 3, messages: 100, cost: 10 },
      },
    });
  });

  it('refuses a team that merges by itself, but reads an older file that says no', () => {
    const steps = (merge: boolean) =>
      read(FEATURE.replace('[steps]', `[steps]\nmerge = ${merge}`));
    expect(steps(true)).toMatchObject({ ok: false, key: 'steps.merge' });
    expect(steps(false).ok).toBe(true);
  });

  it('has no cost limit unless the file sets one', () => {
    const team = read('name = "Small"\n[lead]\nagent = "claude"');
    expect(team.ok && team.value.limits.cost).toBeNull();
  });

  it.each([
    ['[lead]\nagent = "claude"', 'name is missing', null],
    ['name = "A"', 'lead.agent is missing', null],
    [
      'name = "A"\n[lead]\nagent = "gemini"',
      'lead.agent must be one of claude, codex, opencode, antigravity',
      3,
    ],
    [
      'name = "A"\n[lead]\nagent = "claude"\n[[roles]]\nid = "r"\nagent = "codex"\nreviewr = true',
      'roles[1].reviewr is not a known key',
      7,
    ],
    [
      'name = "A"\n[lead]\nagent = "claude"\n[limits]\nagents = "many"',
      'limits.agents must be a whole number',
      5,
    ],
    [
      'name = "A"\n[lead]\nagent = "claude"\n[[checks]]\nname = "size"',
      'checks[1].run is missing',
      4,
    ],
    [
      'name = "A"\n[lead]\nagent = "claude"\n[[roles]]\nid = "r"\nagent = "codex"\n[[roles]]\nid = "r"\nagent = "claude"',
      'roles[2].id is used twice',
      8,
    ],
  ])('refuses %j and finds the line', (source, message, line) => {
    const reading = read(source);
    expect(reading).toMatchObject({ ok: false, message });
    expect(lineOfKey(source, reading.ok ? '' : reading.key)).toBe(line);
  });

  it('writes a file that reads back as the same team', () => {
    const team = read(FEATURE);
    if (!team.ok) throw new Error(team.message);
    expect(read(stringify(teamToTable(team.value)))).toEqual(team);
  });
});

describe('built-in teams', () => {
  const settings = {
    ...defaultSettings('/home'),
    defaultAgent: 'codex' as const,
    reviewModel: { agent: 'claude' as const, model: 'opus', effort: 'high' },
  };

  it('gives Auto your default agent as lead and a review of every change', () => {
    const team = autoTeam(settings);
    expect(team.lead).toMatchObject({
      agent: 'codex',
      model: settings.defaultModels.codex,
    });
    expect(team.steps.review).toBe(true);
    expect(team.roles.find((role) => role.id === 'reviewer')).toMatchObject({
      agent: 'claude',
      model: 'opus',
      canEdit: false,
    });
  });

  it('gives Auto the choices you made for it, but not One agent', () => {
    const builder = {
      agent: 'claude' as const,
      model: 'haiku',
      effort: 'low',
      claudeAccount: 'work',
    };
    const chosen = {
      ...settings,
      autoTeam: { addAgents: 'freely' as const, agents: 2, cost: 5, builder },
    };

    const team = autoTeam(chosen);

    expect(team).toMatchObject({
      addAgents: 'freely',
      limits: { agents: 2, cost: 5 },
    });
    const role = team.roles.find(({ id }) => id === 'builder');
    expect(loadout(role!, chosen)).toEqual(builder);
    expect(soloTeam(chosen)).toMatchObject({
      addAgents: 'never',
      roles: [],
      limits: { cost: null },
    });
  });
});

describe('editing a team', () => {
  const entry = () => {
    const reading = read(FEATURE);
    if (!reading.ok) throw new Error(reading.message);
    const prompts = { '.korev/roles/reviewer.md': 'Review.' };
    return { team: reading.value, prompts };
  };

  it('counts each thing that you changed once', () => {
    const { team, prompts } = entry();
    const [reviewer] = team.roles;
    const steps = { ...team.steps, review: false };

    expect(countChanges(entry(), { team, prompts: {} })).toBe(0);
    expect(
      countChanges(entry(), {
        team: { ...team, steps, roles: [{ ...reviewer, model: 'x' }] },
        prompts: { '.korev/roles/reviewer.md': 'Read.' },
      }),
    ).toBe(3);
    expect(
      countChanges(entry(), { team: { ...team, roles: [] }, prompts }),
    ).toBe(1);
    const checks = [...team.checks, ...team.checks];
    expect(countChanges(entry(), { team: { ...team, checks }, prompts })).toBe(
      1,
    );
  });

  it('puts the prompts in the copy, because a copy has no prompt files', () => {
    const { team, prompts } = entry();
    const copy = copyOfTeam(team, 'Mine', prompts);
    expect(copy).toMatchObject({
      name: 'Mine',
      roles: [{ prompt: 'Review.' }],
    });
  });
});

describe('stepsFor', () => {
  const lint = {
    name: 'lint',
    run: 'npm run lint',
    when: 'each-task' as const,
  };
  const size = {
    name: 'size',
    run: 'npm run size',
    when: 'before-pr' as const,
  };
  const auto = autoTeam(defaultSettings('/home'));
  const repo = (
    agentReview = false,
    source: 'default' | 'settings.toml' = 'default',
  ) =>
    ({
      checks: [lint],
      agentReview,
      sources: { agentReview: source },
    }) as unknown as RepoConfig;

  it('runs the checks of the repository, then those of the team', () => {
    const steps = stepsFor({ ...auto, checks: [size] }, repo());
    expect(steps.checks).toEqual([lint, size]);
  });

  it('runs no checks when the team skips them', () => {
    const team = { ...auto, steps: { ...auto.steps, checks: false } };
    expect(stepsFor(team, repo()).checks).toEqual([]);
  });

  it('lets a repository turn the review of the team on or off', () => {
    const solo = soloTeam(defaultSettings('/home'));
    expect(stepsFor(auto, repo()).review).toBe(true);
    expect(stepsFor(auto, repo(false, 'settings.toml')).review).toBe(false);
    expect(stepsFor(solo, repo(true, 'settings.toml')).review).toBe(true);
  });
});
