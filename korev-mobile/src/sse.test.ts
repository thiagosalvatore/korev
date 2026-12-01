import { describe, expect, it } from 'vitest';
import { createSseParser, type ServerEvent } from './sse';

function parse(chunks: string[]): ServerEvent[] {
  const events: ServerEvent[] = [];
  const feed = createSseParser((event) => events.push(event));
  chunks.forEach(feed);
  return events;
}

describe('createSseParser', () => {
  it('reads named events', () => {
    expect(
      parse(['event: state\ndata: {"a":1}\n\nevent: toast\ndata: {}\n\n']),
    ).toEqual([
      { event: 'state', data: '{"a":1}' },
      { event: 'toast', data: '{}' },
    ]);
  });

  it('joins an event split across chunks', () => {
    expect(parse(['event: ch', 'at\ndata: {"id"', ':"x"}\n', '\n'])).toEqual([
      { event: 'chat', data: '{"id":"x"}' },
    ]);
  });

  it('joins multi-line data with newlines', () => {
    expect(parse(['data: one\ndata: two\n\n'])).toEqual([
      { event: 'message', data: 'one\ntwo' },
    ]);
  });

  // A paired Mac sent 4 MB state events. Re-scanning the whole buffer on every
  // chunk made each event quadratic and froze the phone's JS thread.
  it('reads a large event in small chunks in linear time', () => {
    const data = JSON.stringify(
      Array.from({ length: 40_000 }, (_, i) => ({
        name: `check-${i}`,
        state: 'success',
        url: `https://github.com/acme/api/actions/runs/${i}`,
      })),
    );
    const event = `event: state\ndata: ${data}\n\n`;
    const chunks: string[] = [];
    for (let i = 0; i < event.length; i += 1400)
      chunks.push(event.slice(i, i + 1400));

    const started = performance.now();
    const events = parse(chunks);

    expect(performance.now() - started).toBeLessThan(250);
    expect(events).toEqual([{ event: 'state', data }]);
  });

  it('reads every event wherever the chunks split them', () => {
    const stream = 'event: a\ndata: 1\n\ndata: 2\n\nevent: c\ndata: 3\n\n';
    const expected = [
      { event: 'a', data: '1' },
      { event: 'message', data: '2' },
      { event: 'c', data: '3' },
    ];
    for (let size = 1; size <= stream.length; size++) {
      const chunks: string[] = [];
      for (let i = 0; i < stream.length; i += size)
        chunks.push(stream.slice(i, i + size));
      expect(parse(chunks)).toEqual(expected);
    }
  });

  it('holds back an event until its blank line arrives', () => {
    expect(parse(['event: state\ndata: {}\n'])).toEqual([]);
  });
});
