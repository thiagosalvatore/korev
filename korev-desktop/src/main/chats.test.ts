import { describe, expect, it } from 'vitest';
import type { ChatItem } from '../shared/model';
import { lanesElsewhereNote, replayPrompt } from './chats';

const HISTORY: ChatItem[] = [
  { id: 'u1', kind: 'user', text: 'Hi', at: '', checkpoint: null },
  { id: 'a1', kind: 'assistant', text: 'Hello' },
];

describe('replayPrompt', () => {
  it('puts the conversation before the message', () => {
    expect(replayPrompt(HISTORY, 'Go on')).toMatch(
      /^<previous-conversation>[\s\S]*Assistant: Hello\n<\/previous-conversation>\n\nGo on$/,
    );
  });

  it('keeps a slash command first so the agent still runs it', () => {
    expect(replayPrompt(HISTORY, '/compact')).toMatch(
      /^\/compact\n\n<previous-conversation>[\s\S]*Assistant: Hello\n<\/previous-conversation>$/,
    );
  });
});

describe('lanesElsewhereNote', () => {
  const plan = '## Lanes\n### api\nEndpoint.\n### ui\nPage.';
  const api = { name: 'api', body: 'Endpoint.' };
  const ui = { name: 'ui', body: 'Page.' };

  it('makes this chat the coordinator when every lane is split off', () => {
    const note = lanesElsewhereNote(plan, [api, ui]);

    expect(note).toContain('You coordinate the lanes');
    expect(note).toContain('api, ui');
  });

  it('only rules out the split lanes when one stays here', () => {
    const note = lanesElsewhereNote(plan, [ui]);

    expect(note).toContain('Do not build them here: ui.');
    expect(note).not.toContain('You coordinate the lanes');
  });
});
