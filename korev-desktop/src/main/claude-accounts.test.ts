import { describe, expect, it } from 'vitest';
import { withClaudeToken } from './claude-accounts';

const ENV = {
  PATH: '/usr/bin',
  ANTHROPIC_API_KEY: 'sk-ant-api-key',
  ANTHROPIC_AUTH_TOKEN: 'bearer',
};

describe('withClaudeToken', () => {
  it('signs Claude in with the token and drops keys that would win over it', () => {
    expect(withClaudeToken(ENV, 'sk-ant-oat01-team')).toEqual({
      PATH: '/usr/bin',
      CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-team',
    });
  });

  it('leaves the env alone for the Claude login', () => {
    expect(withClaudeToken(ENV, null)).toBe(ENV);
  });
});
