import { describe, expect, it } from 'vitest';
import {
  claudeAccountEnv,
  cleanSetupToken,
  createClaudeTokens,
  plainSecretBox,
  withClaudeToken,
} from './claude-accounts';
import { createMemoryFileSystem } from './file-system';

const ENV = {
  PATH: '/usr/bin',
  ANTHROPIC_API_KEY: 'sk-ant-api-key',
  ANTHROPIC_AUTH_TOKEN: 'bearer',
  CLAUDE_CODE_USE_BEDROCK: '1',
  CLAUDE_CODE_USE_VERTEX: '1',
};
const USER_DATA = '/user-data';

function tokenStore(fs = createMemoryFileSystem()) {
  return createClaudeTokens(fs, plainSecretBox, USER_DATA);
}

describe('withClaudeToken', () => {
  it('signs Claude in with the token and drops settings that would win over it', () => {
    expect(withClaudeToken(ENV, 'sk-ant-oat01-team')).toEqual({
      PATH: '/usr/bin',
      CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-team',
    });
  });
});

describe('cleanSetupToken', () => {
  it('joins a token that the terminal wrapped over two lines', () => {
    expect(cleanSetupToken(' sk-ant-oat01-te\n am \n')).toBe(
      'sk-ant-oat01-team',
    );
  });
});

describe('claudeAccountEnv', () => {
  it('leaves the env alone for the Claude login', async () => {
    expect(await claudeAccountEnv(tokenStore(), ENV, null)).toBe(ENV);
  });

  it('fails instead of running on the Claude login when the account has no token', async () => {
    await expect(
      claudeAccountEnv(tokenStore(), ENV, 'missing'),
    ).rejects.toThrow();
  });
});

describe('createClaudeTokens', () => {
  it('reads the tokens file again after one read fails', async () => {
    const fs = createMemoryFileSystem();
    await tokenStore(fs).save('team', 'sk-ant-oat01-team');
    const read = fs.read;
    let failures = 1;
    fs.read = async (file) => {
      if (failures-- > 0) throw new Error('Keychain locked');
      return read(file);
    };
    const tokens = tokenStore(fs);

    await expect(tokens.get('team')).rejects.toThrow();
    expect(await tokens.get('team')).toBe('sk-ant-oat01-team');
  });

  it('keeps both tokens when two accounts are saved at the same time', async () => {
    const fs = createMemoryFileSystem();
    const tokens = tokenStore(fs);

    await Promise.all([
      tokens.save('team', 'sk-ant-oat01-team'),
      tokens.save('work', 'sk-ant-oat01-work'),
    ]);

    const reopened = tokenStore(fs);
    expect(await reopened.get('team')).toBe('sk-ant-oat01-team');
    expect(await reopened.get('work')).toBe('sk-ant-oat01-work');
  });

  it('does not keep a token whose write failed', async () => {
    const fs = createMemoryFileSystem();
    const tokens = tokenStore(fs);
    fs.writeAtomic = async () => {
      throw new Error('disk full');
    };

    await expect(tokens.save('team', 'sk-ant-oat01-team')).rejects.toThrow();
    expect(await tokens.get('team')).toBeNull();
  });
});
