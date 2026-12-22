import { useMemo, useState, type ReactNode } from 'react';
import { Button, cn, Icon } from '../../../design-system';
import { parseUnifiedDiff } from '../../../shared/diff';
import {
  changedFiles,
  citedPatch,
  findFilePatch,
  uncoveredFiles,
  type CodeChange,
  type Explainer,
  type ExplainerContent,
  type FilePatch,
  type MissionPart,
  type Risk,
  type TourStep,
} from '../../../shared/explainer';
import type { Mission } from '../../../shared/missions';
import type {
  AppState,
  FileChange,
  FileStatus,
  Workspace,
} from '../../../shared/model';
import { PatchDiff } from '../../diff/FileDiff';
import {
  Briefing,
  Flow,
  Glossary,
  Overview,
  Questions,
  Risks,
  StatusBanner,
} from '../../explainer/ExplainerView';
import { RichText } from '../../explainer/RichText';
import { useArrowKeys } from '../../explainer/Walkthrough';
import { updateExplainerUi, useUi } from '../../ui-store';
import { addComment, deleteComments, useWorkspaceUi } from './pending-comments';
import { ReviewLayout } from './ReviewLayout';

const OVERVIEW = -1;
const NO_STEPS: number[] = [];

function useUnderstood(sessionId: string, writtenAt: string): number[] {
  return useUi((ui) => {
    const saved = ui.explainers[sessionId];
    return saved?.writtenAt === writtenAt ? saved.understood : NO_STEPS;
  });
}

function markUnderstood(sessionId: string, writtenAt: string, step: number) {
  updateExplainerUi(sessionId, (current) => {
    const known = current.writtenAt === writtenAt ? current.understood : [];
    return { writtenAt, understood: [...new Set([...known, step])] };
  });
}

function changeOf(file: FilePatch, patch: string): FileChange {
  const count = (type: string) =>
    parseUnifiedDiff(patch).filter((row) => row.type === type).length;
  const added = /^new file mode/m.test(file.patch);
  const status: FileStatus = file.deleted ? 'D' : added ? 'A' : 'M';
  return {
    path: file.path,
    status,
    additions: count('add'),
    deletions: count('del'),
  };
}

interface StepFile {
  file: FilePatch;
  changes: CodeChange[];
}

function filesOfStep(step: TourStep, files: FilePatch[]): StepFile[] {
  return [...new Set(step.changes.map(({ file }) => file))].flatMap((path) => {
    const file = findFilePatch(files, path, step);
    const changes = step.changes.filter((change) => change.file === path);
    return file ? [{ file, changes }] : [];
  });
}

function isRiskOf({ file, part }: Risk, files: StepFile[]): boolean {
  return files.some(
    (entry) =>
      entry.file.path === file && (part ?? entry.file.part) === entry.file.part,
  );
}

function partOf(file: FilePatch | undefined, parts: MissionPart[]) {
  return file?.part ? parts[file.part - 1] : undefined;
}

function StepButton({
  active,
  mark,
  title,
  detail,
  onClick,
}: {
  active: boolean;
  mark: ReactNode;
  title: string;
  detail?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? 'step' : undefined}
      className={cn(
        'flex w-full cursor-pointer items-start gap-2.5 rounded-md border-0 bg-transparent px-2.5 py-2 text-left hover:bg-hover',
        active && 'bg-active',
      )}
      onClick={onClick}
    >
      <span className="flex size-[18px] flex-none items-center justify-center rounded-full bg-inset text-2xs font-semibold text-fg-2">
        {mark}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm leading-snug font-medium text-fg-1">
          {title}
        </span>
        {detail ? (
          <span className="truncate text-xs text-fg-3">{detail}</span>
        ) : null}
      </span>
    </button>
  );
}

function whyNoComments(workspace: Workspace | undefined, outdated: boolean) {
  if (!workspace) return 'The workspace of this file is deleted.';
  if (workspace.archivedAt) return 'Archived. Reopen it to comment.';
  if (outdated) return 'The code changed. Comment by file instead.';
  return null;
}

function StepFileDiff({
  workspace,
  outdated,
  file,
  changes,
}: StepFile & { workspace: Workspace | undefined; outdated: boolean }) {
  const layout = useUi((ui) => ui.diffLayout);
  const workspaceId = workspace?.id ?? '';
  const { comments } = useWorkspaceUi(workspaceId);
  const patch = useMemo(() => citedPatch(file, changes), [file, changes]);
  const closed = whyNoComments(workspace, outdated);
  return (
    <PatchDiff
      change={changeOf(file, patch)}
      patch={patch}
      layout={layout}
      comments={comments}
      reviewThreads={[]}
      viewed={false}
      actions={
        closed ? <span className="text-xs text-fg-3">{closed}</span> : null
      }
      onComment={
        closed ? undefined : (comment) => addComment(workspaceId, comment)
      }
      onDeleteComment={(id) => deleteComments(workspaceId, [id])}
    />
  );
}

function LookClosely({
  content,
  files,
}: {
  content: ExplainerContent;
  files: StepFile[];
}) {
  const risks = content.risks.filter((risk) => isRiskOf(risk, files));
  return risks.map((risk) => (
    <div key={risk.title} className="flex items-start gap-2 text-sm text-fg-1">
      <Icon
        name="eye"
        size={15}
        className="mt-0.5 flex-none text-warning-text"
      />
      <div className="flex min-w-0 flex-col gap-1">
        <b className="font-semibold">Look closely: {risk.title}</b>
        <RichText text={risk.explanation} glossary={content.glossary} />
      </div>
    </div>
  ));
}

function Step({
  mission,
  parts,
  content,
  files,
  index,
  outdated,
  understood,
  onUnderstood,
}: {
  mission: Mission;
  parts: MissionPart[];
  content: ExplainerContent;
  files: FilePatch[];
  index: number;
  outdated: boolean;
  understood: boolean;
  onUnderstood: () => void;
}) {
  const step = content.tour[index];
  const last = index === content.tour.length - 1;
  const shown = useMemo(() => filesOfStep(step, files), [step, files]);
  const workspaceOf = ({ file }: StepFile) =>
    mission.workspaces.find(
      ({ id }) => id === partOf(file, parts)?.workspaceId,
    );
  return (
    <article aria-label={`Step ${index + 1}: ${step.title}`}>
      <div className="flex max-w-[760px] flex-col gap-3 px-5 py-4">
        <h2 className="m-0 type-h3 text-fg-1">{step.title}</h2>
        <div className="flex flex-col gap-2 text-sm leading-relaxed text-fg-1 select-text">
          <RichText text={step.explanation} glossary={content.glossary} />
          <RichText
            text={step.why}
            glossary={content.glossary}
            className="text-fg-2"
          />
        </div>
        <LookClosely content={content} files={shown} />
        <Button
          size="sm"
          className="self-start"
          variant={understood ? 'secondary' : 'primary'}
          onClick={onUnderstood}
        >
          {understood && last ? 'Understood' : null}
          {understood && !last ? 'Next' : null}
          {!understood && last ? 'I understand this' : null}
          {!understood && !last ? 'I understand, next' : null}
        </Button>
      </div>
      <div className="border-t border-border-1">
        {shown.map((entry) => (
          <StepFileDiff
            key={entry.file.path}
            workspace={workspaceOf(entry)}
            outdated={outdated}
            {...entry}
          />
        ))}
        {shown.length ? null : (
          <p className="m-0 p-5 text-sm text-fg-3">
            This step has no lines in the changes.
          </p>
        )}
      </div>
    </article>
  );
}

function stepDetail(step: TourStep, files: FilePatch[], parts: MissionPart[]) {
  const path = step.changes[0]?.file;
  const part = path && partOf(findFilePatch(files, path, step), parts);
  const repo = part && parts.length > 1 ? part.title.split(':')[0] : null;
  return [repo, path?.split('/').pop()].filter(Boolean).join(' · ');
}

export function ReviewByStep({
  state,
  mission,
  sessionId,
  explainer,
  content,
  onShowFiles,
}: {
  state: AppState;
  mission: Mission;
  sessionId: string;
  explainer: Explainer;
  content: ExplainerContent;
  onShowFiles: () => void;
}) {
  const { ref, patch, latestRevision } = explainer;
  const outdated = Boolean(latestRevision && latestRevision !== ref.revision);
  const writtenAt = explainer.writtenAt ?? ref.revision;
  const parts = ref.parts ?? [];
  const { tour, glossary } = content;
  const [chosen, setChosen] = useState(OVERVIEW);
  const at = Math.min(chosen, tour.length - 1);
  const files = useMemo(() => changedFiles(patch), [patch]);
  const understood = useUnderstood(sessionId, writtenAt);
  const uncovered = useMemo(
    () => uncoveredFiles(content, patch).length,
    [content, patch],
  );
  const go = (index: number) =>
    setChosen(Math.min(Math.max(index, OVERVIEW), tour.length - 1));
  useArrowKeys((delta) => go(at + delta));
  const openRisk = (risk: Risk) => {
    const step = tour.findIndex((entry) =>
      isRiskOf(risk, filesOfStep(entry, files)),
    );
    return step < 0 ? onShowFiles() : go(step);
  };

  return (
    <ReviewLayout
      state={state}
      mission={mission}
      label="Steps"
      shown={String(at)}
      list={
        <>
          <p className="m-0 px-2.5 py-1.5 text-xs text-fg-3">
            {understood.length} of {tour.length} understood
          </p>
          <StepButton
            active={at === OVERVIEW}
            mark={<Icon name="book-open" size={11} />}
            title="Overview"
            detail={content.briefing ? 'Read it or listen to it' : undefined}
            onClick={() => go(OVERVIEW)}
          />
          {tour.map((step, index) => (
            <StepButton
              key={index}
              active={index === at}
              mark={
                understood.includes(index) ? (
                  <Icon name="check" size={11} />
                ) : (
                  index + 1
                )
              }
              title={step.title}
              detail={stepDetail(step, files, parts)}
              onClick={() => go(index)}
            />
          ))}
          {uncovered ? (
            <Button
              size="sm"
              variant="ghost"
              icon="triangle-alert"
              className="mt-2"
              onClick={onShowFiles}
            >
              {uncovered} {uncovered === 1 ? 'file is' : 'files are'} in no step
            </Button>
          ) : null}
        </>
      }
    >
      <div className="p-3 empty:hidden">
        <StatusBanner sessionId={sessionId} explainer={explainer} />
      </div>
      {at === OVERVIEW ? (
        <div className="flex max-w-[820px] flex-col gap-7 px-5 pt-2 pb-8 select-text">
          <Briefing
            sessionId={sessionId}
            title={mission.title}
            content={content}
          />
          <Overview content={content} glossary={glossary} />
          <Flow flow={content.flow} glossary={glossary} />
          <Risks risks={content.risks} glossary={glossary} onOpen={openRisk} />
          <Questions questions={content.questions} />
          <Glossary glossary={glossary} />
          <Button
            variant="primary"
            className="self-start"
            onClick={() => go(0)}
          >
            Start with step 1
          </Button>
        </div>
      ) : (
        <Step
          key={at}
          mission={mission}
          parts={parts}
          content={content}
          files={files}
          index={at}
          outdated={outdated}
          understood={understood.includes(at)}
          onUnderstood={() => {
            markUnderstood(sessionId, writtenAt, at);
            go(at + 1);
          }}
        />
      )}
    </ReviewLayout>
  );
}
