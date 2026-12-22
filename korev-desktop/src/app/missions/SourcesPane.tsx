import { useEffect, useMemo, useState } from 'react';
import { cn, highlightCode } from '../../design-system';
import type { AppState, AskChat, AskFile } from '../../shared/model';
import {
  answerSources,
  excerpts,
  type AnswerSource,
  type LineRange,
  type SourceLine,
} from '../../shared/sources';
import { api } from '../bridge';
import { languageOf } from '../diff/language';
import { useTranscript } from '../hooks';

interface ReadSource extends AskFile {
  parts: SourceLine[][];
}

const sourceKey = ({ repoId, path }: AskFile) => `${repoId}:${path}`;

async function readSources(
  askChatId: string,
  wanted: AnswerSource[],
): Promise<ReadSource[]> {
  const files = await Promise.all(
    wanted.map(({ file }) => api.readAskFile(askChatId, file)),
  );
  const found = new Map<string, { file: AskFile; lines: LineRange[] }>();
  files.forEach((file, index) => {
    if (!file) return;
    const lines = found.get(sourceKey(file))?.lines ?? [];
    found.set(sourceKey(file), {
      file,
      lines: [...lines, ...wanted[index].lines],
    });
  });
  return [...found.values()]
    .map(({ file, lines }) => ({ ...file, parts: excerpts(file.text, lines) }))
    .filter(({ parts }) => parts.length);
}

function useSources(ask: AskChat): ReadSource[] {
  const items = useTranscript(ask.session.id);
  const named = JSON.stringify(
    useMemo(() => answerSources(items ?? []), [items]),
  );
  const [sources, setSources] = useState<ReadSource[]>([]);
  useEffect(() => {
    let isCurrent = true;
    void readSources(ask.id, JSON.parse(named) as AnswerSource[]).then(
      (read) => {
        if (isCurrent) setSources(read);
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [ask.id, named]);
  return sources;
}

function SourceCard({
  source: { path, parts },
  repoName,
}: {
  source: ReadSource;
  repoName: string | undefined;
}) {
  const language = languageOf(path);
  return (
    <article
      aria-label={path}
      className="overflow-hidden rounded-lg border border-border-1"
    >
      <header className="flex items-center gap-2 border-b border-border-1 px-3 py-2">
        <h3 className="m-0 min-w-0 flex-1 truncate font-mono text-xs font-medium text-fg-1">
          {path}
        </h3>
        <span className="flex-none text-xs text-fg-3">{repoName}</span>
      </header>
      {parts.map((lines) => (
        <div
          key={lines[0].number}
          className="kv-diff border-b border-border-1 py-1 last:border-b-0"
        >
          <table>
            <tbody>
              {lines.map(({ number, text, named }) => (
                <tr key={number} className={cn(named && 'bg-accent-subtle')}>
                  <td className="kv-diff__num">{number}</td>
                  <td className="pr-3 break-words whitespace-pre-wrap">
                    {highlightCode(text, language)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </article>
  );
}

export function SourcesPane({ state, ask }: { state: AppState; ask: AskChat }) {
  const sources = useSources(ask);
  return (
    <>
      <div className="flex h-11 flex-none items-center gap-2 border-b border-border-1 px-4">
        <h2 className="m-0 text-sm font-semibold text-fg-1">
          Files behind the answer
        </h2>
        {sources.length ? (
          <span className="text-xs text-fg-3">{sources.length}</span>
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {sources.length ? (
          sources.map((source) => (
            <SourceCard
              key={sourceKey(source)}
              source={source}
              repoName={
                state.repos.find(({ id }) => id === source.repoId)?.name
              }
            />
          ))
        ) : (
          <p className="m-0 text-sm text-fg-3">
            The lines that the answer names show here.
          </p>
        )}
      </div>
    </>
  );
}
