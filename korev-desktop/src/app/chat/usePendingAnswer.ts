import { useState } from 'react';
import {
  answerQuestions,
  finishedTextPlan,
  picksFor,
  planAwaitingReview,
  questionAwaitingAnswer,
  withPick,
  type AppState,
  type ChatItem,
  type ChatSession,
  type PermissionResponse,
  type PickedAnswers,
  type PlanLane,
  type Workspace,
} from '../../shared/model';
import { laneRepos } from '../../shared/workspaces';
import { handoffPlan } from '../actions';
import { api } from '../bridge';
import { reportFailure } from '../ui/toast';

export function usePendingAnswer(
  state: AppState,
  workspace: Workspace | null,
  session: ChatSession,
  items: ChatItem[] | null,
) {
  const [picked, setPicked] = useState<PickedAnswers | null>(null);
  const running = state.runningSessions.includes(session.id);
  const question = questionAwaitingAnswer(items);
  const picks = picksFor(picked, question?.id);
  const textPlan = workspace ? finishedTextPlan(session, items, running) : null;

  return {
    question,
    picks,
    answerReady: Boolean(
      question?.questions && answerQuestions(question.questions, picks),
    ),
    textPlan,
    reviewingPlan: Boolean(textPlan) || planAwaitingReview(items),
    laneRepos: workspace ? laneRepos(state, workspace) : [],
    pick(itemId: string, questionText: string, labels: string[]) {
      setPicked((current) => withPick(current, itemId, questionText, labels));
    },
    respond(itemId: string, response: PermissionResponse) {
      void api
        .respondPermission(session.id, itemId, response)
        .then(reportFailure);
    },
    approvePlan(lanes: PlanLane[], unattended: boolean) {
      void api.approvePlan(session.id, lanes, unattended).then(reportFailure);
    },
    handoff: workspace
      ? () => void handoffPlan(workspace, session.id)
      : undefined,
  };
}
