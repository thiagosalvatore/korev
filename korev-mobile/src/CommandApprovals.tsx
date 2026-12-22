import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import type {
  AppState,
  CommandApproval,
} from '../../korev-desktop/src/shared/model';
import { attempt } from './attempt';
import { useAppState } from './hooks';
import { useConnection } from './korev';

function newApproval(state: AppState | null, asked: Set<string>) {
  return state?.commandApprovals?.find(({ commands }) =>
    commands.some(({ id }) => !asked.has(id)),
  );
}

function describe({ commands }: CommandApproval): string {
  return commands
    .map(
      ({ name, value, changed }) =>
        `${name}${changed ? ' (changed)' : ''}\n${value}`,
    )
    .join('\n\n');
}

export function CommandApprovals() {
  const { api } = useConnection();
  const state = useAppState();
  const asked = useRef(new Set<string>());
  useEffect(() => {
    const approval = newApproval(state, asked.current);
    if (!state || !approval) return;
    const ids = approval.commands.map(({ id }) => id);
    for (const id of ids) asked.current.add(id);
    const repo = state.repos.find(({ id }) => id === approval.repoId);
    const answer = (allow: boolean) =>
      void attempt('Korev could not save your answer', () =>
        api.answerCommands(approval.repoId, ids, allow),
      );
    Alert.alert(
      `${repo?.name ?? 'A repository'} wants to run commands on your Mac`,
      describe(approval),
      [
        { text: 'Decide later', style: 'cancel' },
        {
          text: "Don't run",
          style: 'destructive',
          onPress: () => answer(false),
        },
        { text: 'Allow and run', onPress: () => answer(true) },
      ],
    );
  }, [api, state]);
  return null;
}
