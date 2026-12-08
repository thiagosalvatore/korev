import path from 'node:path';
import type { FileSystem } from './file-system';

const TOKEN_VARIABLE = 'CLAUDE_CODE_OAUTH_TOKEN';
const OVERRIDING_VARIABLES = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'];
const TOKENS_FILE = 'claude-accounts';
const SETUP_TOKEN_PREFIX = 'sk-ant-oat';
const UTF8 = 'utf8';

export interface SecretBox {
  seal(text: string): Buffer;
  open(sealed: Buffer): string;
}

export const plainSecretBox: SecretBox = {
  seal: (text) => Buffer.from(text, UTF8),
  open: (sealed) => sealed.toString(UTF8),
};

export interface ClaudeTokens {
  get(accountId: string): Promise<string | null>;
  save(accountId: string, token: string): Promise<void>;
  remove(accountId: string): Promise<void>;
}

type TokensById = Record<string, string>;

export function isSetupToken(token: string): boolean {
  return token.startsWith(SETUP_TOKEN_PREFIX);
}

export function withClaudeToken(
  env: NodeJS.ProcessEnv,
  token: string | null,
): NodeJS.ProcessEnv {
  if (!token) return env;
  const signedIn: NodeJS.ProcessEnv = { ...env, [TOKEN_VARIABLE]: token };
  for (const name of OVERRIDING_VARIABLES) delete signedIn[name];
  return signedIn;
}

export function createClaudeTokens(
  fs: FileSystem,
  box: SecretBox,
  userDataPath: string,
): ClaudeTokens {
  const file = path.join(userDataPath, TOKENS_FILE);
  let loaded: Promise<TokensById> | null = null;

  async function load(): Promise<TokensById> {
    const sealed = await fs.read(file);
    return sealed ? (JSON.parse(box.open(sealed)) as TokensById) : {};
  }

  function tokens(): Promise<TokensById> {
    loaded ??= load();
    return loaded;
  }

  async function write(next: TokensById) {
    loaded = Promise.resolve(next);
    await fs.writeAtomic(file, box.seal(JSON.stringify(next)));
  }

  return {
    get: async (accountId) => (await tokens())[accountId] ?? null,
    async save(accountId, token) {
      await write({ ...(await tokens()), [accountId]: token });
    },
    async remove(accountId) {
      const { [accountId]: _removed, ...kept } = await tokens();
      await write(kept);
    },
  };
}

export async function claudeAccountEnv(
  tokens: ClaudeTokens,
  env: NodeJS.ProcessEnv,
  accountId: string | null,
): Promise<NodeJS.ProcessEnv> {
  return withClaudeToken(env, accountId ? await tokens.get(accountId) : null);
}
