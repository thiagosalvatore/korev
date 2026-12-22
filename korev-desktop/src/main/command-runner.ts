import { spawn, type ChildProcess } from 'node:child_process';

const MISSING_COMMAND_CODE = 'ENOENT';
const MAX_OUTPUT_CHARS = 5_000_000;
const KILL_AFTER_MS = 2_000;

export interface CommandOptions {
  timeoutMs: number;
  cwd?: string;
  stdin?: string;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  ownProcessGroup?: boolean;
  onStdoutLine?: (line: string) => void;
}

export interface CommandResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

export type CommandRunner = (
  file: string,
  args: readonly string[],
  options: CommandOptions,
) => Promise<CommandResult>;

export class CommandNotFoundError extends Error {
  constructor(file: string) {
    super(`${file} is not installed`);
    this.name = 'CommandNotFoundError';
  }
}

export class CommandTimeoutError extends Error {
  constructor(file: string) {
    super(`${file} did not finish in time`);
    this.name = 'CommandTimeoutError';
  }
}

export class CommandAbortedError extends Error {
  constructor(file: string) {
    super(`${file} was stopped`);
    this.name = 'CommandAbortedError';
  }
}

function ignoreClosedStdin() {}

function outputCollector() {
  let text = '';
  return {
    append(chunk: Buffer) {
      if (text.length < MAX_OUTPUT_CHARS) text += chunk.toString('utf8');
    },
    text: () => text.slice(0, MAX_OUTPUT_CHARS),
  };
}

const NEWLINE = '\n';

function lineSplitter(onLine: (line: string) => void) {
  let partial = '';
  return {
    append(chunk: Buffer) {
      const lines = (partial + chunk.toString('utf8')).split(NEWLINE);
      partial = lines.pop() ?? '';
      lines.forEach(onLine);
    },
    flush() {
      if (partial) onLine(partial);
      partial = '';
    },
  };
}

function spawnError(file: string, error: NodeJS.ErrnoException): Error {
  return error.code === MISSING_COMMAND_CODE
    ? new CommandNotFoundError(file)
    : error;
}

function killGroup(child: ChildProcess, signal: NodeJS.Signals) {
  try {
    process.kill(-child.pid!, signal);
  } catch {
    child.kill(signal);
  }
}

function stopChild(child: ChildProcess, ownProcessGroup = false) {
  if (!ownProcessGroup || !child.pid) {
    child.kill();
    return;
  }
  killGroup(child, 'SIGTERM');
  const timer = setTimeout(() => killGroup(child, 'SIGKILL'), KILL_AFTER_MS);
  child.once('close', () => clearTimeout(timer));
}

export const runProcess: CommandRunner = (file, args, options) =>
  new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new CommandAbortedError(file));
      return;
    }
    const child = spawn(file, args, {
      cwd: options.cwd,
      env: options.env,
      detached: options.ownProcessGroup,
    });
    const stdout = outputCollector();
    const stderr = outputCollector();
    const lines = options.onStdoutLine
      ? lineSplitter(options.onStdoutLine)
      : null;
    let stopReason: Error | null = null;

    function stop(reason: Error) {
      stopReason = reason;
      stopChild(child, options.ownProcessGroup);
    }
    const onAbort = () => stop(new CommandAbortedError(file));
    const timer = setTimeout(
      () => stop(new CommandTimeoutError(file)),
      options.timeoutMs,
    );
    options.signal?.addEventListener('abort', onAbort, { once: true });

    function settle() {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    }

    child.stdout.on('data', stdout.append);
    if (lines) child.stdout.on('data', lines.append);
    child.stderr.on('data', stderr.append);
    child.stdin.on('error', ignoreClosedStdin);
    child.on('error', (error) => {
      settle();
      reject(spawnError(file, error));
    });
    child.on('close', (exitCode) => {
      settle();
      lines?.flush();
      if (stopReason) reject(stopReason);
      else resolve({ exitCode, stdout: stdout.text(), stderr: stderr.text() });
    });
    child.stdin.end(options.stdin ?? '');
  });
