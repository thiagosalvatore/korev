import { stripVTControlCharacters } from 'node:util';
import { errorMessage, type Context } from './context';
import { DEFAULT_SHELL } from './login-path';

const CHECK_TIMEOUT_MS = 20 * 60_000;

export interface CommandOutcome {
  passed: boolean;
  finished: boolean;
  output: string;
}

export async function runCheckCommand(
  ctx: Context,
  cwd: string,
  command: string,
  options: { env: NodeJS.ProcessEnv; signal?: AbortSignal },
): Promise<CommandOutcome> {
  try {
    const result = await ctx.deps.run(
      ctx.deps.shell || DEFAULT_SHELL,
      ['-lc', command],
      { ...options, cwd, timeoutMs: CHECK_TIMEOUT_MS, ownProcessGroup: true },
    );
    return {
      passed: result.exitCode === 0,
      finished: result.exitCode !== null,
      output: stripVTControlCharacters(
        `${result.stdout}\n${result.stderr}`,
      ).trim(),
    };
  } catch (error) {
    return { passed: false, finished: false, output: errorMessage(error) };
  }
}
