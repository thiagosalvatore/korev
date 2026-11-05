import type { AutomationDraft } from './model';
import { WEEKDAYS } from './schedule';

export const AUTOMATION_EXAMPLES: AutomationDraft[] = [
  {
    name: 'Support tickets',
    prompt:
      'Read my open support tickets. For each one assigned to me that is not in progress and needs a code change, open a workspace to fix it.',
    schedule: {
      kind: 'interval',
      minutes: 10,
      days: WEEKDAYS,
      window: { from: '09:00', until: '18:00' },
    },
    repoIds: [],
    enabled: true,
  },
  {
    name: 'Morning PR review',
    prompt:
      'List the pull requests on GitHub that wait for my review. For each one, say what it changes and what I should look at first. Do not open workspaces.',
    schedule: { kind: 'times', times: ['09:00'], days: WEEKDAYS },
    repoIds: [],
    enabled: true,
  },
  {
    name: 'Dependency updates',
    prompt:
      'Check my repositories for outdated dependencies that have security fixes. For each one, open a workspace that updates it and runs the tests.',
    schedule: { kind: 'times', times: ['10:00'], days: [1] },
    repoIds: [],
    enabled: true,
  },
];
