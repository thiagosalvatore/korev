export interface ServerEvent {
  event: string;
  data: string;
}

const EVENT_SEPARATOR = '\n\n';
const DEFAULT_EVENT = 'message';

function parseEvent(block: string): ServerEvent | null {
  let event = DEFAULT_EVENT;
  const data: string[] = [];
  for (const line of block.split('\n')) {
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    if (field === 'data') data.push(value);
  }
  return data.length ? { event, data: data.join('\n') } : null;
}

export function createSseParser(onEvent: (event: ServerEvent) => void) {
  // Chunks of the event in progress, joined once the event ends. Appending to
  // one growing string and searching it on every chunk is quadratic, and a
  // multi-megabyte state event then blocks the JS thread for seconds.
  let pending: string[] = [];
  return (chunk: string) => {
    let text = chunk.replace(/\r\n?/g, '\n');
    // A separator can start with the last character of the previous chunk.
    let carry = pending.length ? pending[pending.length - 1].slice(-1) : '';
    let end = (carry + text).indexOf(EVENT_SEPARATOR);
    while (end !== -1) {
      const cut = end - carry.length;
      const head = pending.join('');
      const block = cut < 0 ? head.slice(0, cut) : head + text.slice(0, cut);
      const event = parseEvent(block);
      if (event) onEvent(event);
      text = text.slice(cut + EVENT_SEPARATOR.length);
      pending = [];
      carry = '';
      end = text.indexOf(EVENT_SEPARATOR);
    }
    if (text) pending.push(text);
  };
}
