import path from 'node:path';
import type { FileSystem } from './file-system';

const TOKEN_VARIABLE = 'CLAUDE_CODE_OAUTH_TOKEN';
const OVERRIDING_VARIABLES = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
];
const TOKENS_FILE = 'claude-accounts';
const SETUP_TOKEN_PREFIX = 'sk-ant-oat';
const UTF8 = 'utf8';
const WHITESPACE = /\s+/g;
const MISSING_TOKEN =
  'The token for this Claude account is missing. Remove the account in Settings and add it again.';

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

export function cleanSetupToken(pasted: string): string {
  return pasted.replace(WHITESPACE, '');
}

export function isSetupToken(token: string): boolean {
  return token.startsWith(SETUP_TOKEN_PREFIX);
}

export function withClaudeToken(
  env: NodeJS.ProcessEnv,
  token: string,
): NodeJS.ProcessEnv {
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
  let writes: Promise<unknown> = Promise.resolve();

  async function load(): Promise<TokensById> {
    const sealed = await fs.read(file);
    return sealed ? (JSON.parse(box.open(sealed)) as TokensById) : {};
  }

  function tokens(): Promise<TokensById> {
    loaded ??= load().catch((error: unknown) => {
      loaded = null;
      throw error;
    });
    return loaded;
  }

  function update(change: (current: TokensById) => TokensById) {
    const write = writes.then(async () => {
      const next = change(await tokens());
      await fs.writeAtomic(file, box.seal(JSON.stringify(next)));
      loaded = Promise.resolve(next);
    });
    writes = write.catch(() => undefined);
    return write;
  }

  return {
    get: async (accountId) => (await tokens())[accountId] ?? null,
    save: (accountId, token) =>
      update((current) => ({ ...current, [accountId]: token })),
    remove: (accountId) => update(({ [accountId]: _removed, ...kept }) => kept),
  };
}

export async function claudeAccountEnv(
  tokens: ClaudeTokens,
  env: NodeJS.ProcessEnv,
  accountId: string | null,
): Promise<NodeJS.ProcessEnv> {
  if (!accountId) return env;
  const token = await tokens.get(accountId);
  if (!token) throw new Error(MISSING_TOKEN);
  return withClaudeToken(env, token);
}
