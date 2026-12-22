import { stringify } from 'smol-toml';
import { teamToTable, type Team } from './teams';

const LONG_PROMPT = /^prompt = "(.*\\n.*)"$/gm;
const ESCAPED = /\\(.)/g;

function overSeveralLines(_line: string, escapedText: string): string {
  const text = escapedText.replace(ESCAPED, (escape, letter) =>
    letter === 'n' ? '\n' : escape,
  );
  return `prompt = """\n${text}"""`;
}

export function teamToml(team: Team): string {
  return `${stringify(teamToTable(team))}\n`.replace(
    LONG_PROMPT,
    overSeveralLines,
  );
}
