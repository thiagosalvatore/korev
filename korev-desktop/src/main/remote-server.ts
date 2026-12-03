import { timingSafeEqual } from 'node:crypto';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { REMOTE_METHODS, type KorevApi, type KorevEvents } from '../shared/api';
import { remoteState } from '../shared/remote-state';
import { isScriptRef } from './context';
import { callHandler, UnknownMethodError, type IpcHandlers } from './ipc';

const REMOTE_EVENTS: ReadonlySet<keyof KorevEvents> = new Set([
  'state',
  'chat',
  'toast',
  'announce',
  'terminal-output',
  'terminal-exit',
]);
const TERMINAL_EVENTS: ReadonlySet<keyof KorevEvents> = new Set([
  'terminal-output',
  'terminal-exit',
]);

function reachesPhone<E extends keyof KorevEvents>(
  event: E,
  payload: KorevEvents[E],
): boolean {
  if (!REMOTE_EVENTS.has(event)) return false;
  if (!TERMINAL_EVENTS.has(event)) return true;
  return isScriptRef((payload as KorevEvents['terminal-output']).ref);
}

export const DEFAULT_REMOTE_PORT = 7420;
export const HEARTBEAT_MS = 15_000;
const HEARTBEAT = ': ping\n\n';
export const LOOPBACK_HOST = '127.0.0.1';
const MAX_BODY_BYTES = 10 * 1024 * 1024;
const DEVICE_HEADER = 'x-korev-device';
const MAX_DEVICE_NAME_LENGTH = 64;
const UNKNOWN_DEVICE = 'Unknown device';

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;
const HTTP_PAYLOAD_TOO_LARGE = 413;
const HTTP_SERVER_ERROR = 500;

export interface RemoteServer {
  port: number;
  broadcast<E extends keyof KorevEvents>(
    event: E,
    payload: KorevEvents[E],
  ): void;
  devices(): string[];
  close(): Promise<void>;
}

export interface RemoteServerOptions {
  api: Partial<KorevApi>;
  token: string;
  host: string;
  port: number;
  onDevicesChange(): void;
}

class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function remoteHandlers(api: Partial<KorevApi>): IpcHandlers {
  const { getState } = api;
  const phoneApi: Partial<KorevApi> = {
    ...api,
    ...(getState && { getState: async () => remoteState(await getState()) }),
  };
  return Object.fromEntries(
    REMOTE_METHODS.filter((method) => phoneApi[method]).map((method) => [
      method,
      phoneApi[method],
    ]),
  ) as IpcHandlers;
}

function remotePayload<E extends keyof KorevEvents>(
  event: E,
  payload: KorevEvents[E],
): unknown {
  return event === 'state'
    ? remoteState(payload as KorevEvents['state'])
    : payload;
}

function isAuthorized(request: IncomingMessage, token: string): boolean {
  const expected = Buffer.from(`Bearer ${token}`);
  const given = Buffer.from(request.headers.authorization ?? '');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES)
      throw new RequestError(HTTP_PAYLOAD_TOO_LARGE, 'Request too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const body = await readBody(request);
  try {
    return JSON.parse(body);
  } catch {
    throw new RequestError(HTTP_BAD_REQUEST, 'Body is not JSON');
  }
}

function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

function errorStatus(error: unknown): number {
  if (error instanceof RequestError) return error.status;
  if (error instanceof UnknownMethodError) return HTTP_NOT_FOUND;
  return HTTP_SERVER_ERROR;
}

async function handleCall(
  request: IncomingMessage,
  response: ServerResponse,
  handlers: IpcHandlers,
) {
  try {
    const { method, args } = (await readJson(request)) as {
      method?: unknown;
      args?: unknown;
    };
    const result = await callHandler(handlers, String(method), args);
    sendJson(response, HTTP_OK, { result: result ?? null });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sendJson(response, errorStatus(error), { error: message });
  }
}

function deviceName(request: IncomingMessage): string {
  const named = request.headers[DEVICE_HEADER];
  const name = typeof named === 'string' ? named.trim() : '';
  if (name) return name.slice(0, MAX_DEVICE_NAME_LENGTH);
  return request.socket.remoteAddress ?? UNKNOWN_DEVICE;
}

function openEventStream(
  request: IncomingMessage,
  response: ServerResponse,
  subscribers: Map<ServerResponse, string>,
  onDevicesChange: () => void,
) {
  response.writeHead(HTTP_OK, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });
  response.write(HEARTBEAT);
  subscribers.set(response, deviceName(request));
  onDevicesChange();
  response.on('close', () => {
    subscribers.delete(response);
    onDevicesChange();
  });
}

export function startRemoteServer(
  options: RemoteServerOptions,
): Promise<RemoteServer> {
  const subscribers = new Map<ServerResponse, string>();
  const handlers = remoteHandlers(options.api);
  const server = createServer((request, response) => {
    if (!isAuthorized(request, options.token)) {
      sendJson(response, HTTP_UNAUTHORIZED, { error: 'Unauthorized' });
      return;
    }
    if (request.method === 'POST' && request.url === '/call') {
      void handleCall(request, response, handlers);
      return;
    }
    if (request.method === 'GET' && request.url === '/events') {
      openEventStream(request, response, subscribers, options.onDevicesChange);
      return;
    }
    sendJson(response, HTTP_NOT_FOUND, { error: 'Not found' });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => {
      const heartbeat = setInterval(() => {
        for (const subscriber of subscribers.keys())
          subscriber.write(HEARTBEAT);
      }, HEARTBEAT_MS);
      resolve({
        port: (server.address() as AddressInfo).port,
        broadcast(event, payload) {
          if (!subscribers.size || !reachesPhone(event, payload)) return;
          const data = JSON.stringify(remotePayload(event, payload));
          const message = `event: ${event}\ndata: ${data}\n\n`;
          for (const subscriber of subscribers.keys())
            subscriber.write(message);
        },
        devices: () => [...subscribers.values()],
        close() {
          clearInterval(heartbeat);
          for (const subscriber of subscribers.keys()) subscriber.end();
          server.closeAllConnections();
          return new Promise((done) => server.close(() => done()));
        },
      });
    });
  });
}
