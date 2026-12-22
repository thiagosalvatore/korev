import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface FakePr {
  number: number;
  url: string;
  title: string;
  state: 'OPEN' | 'CLOSED' | 'MERGED';
  headRefName: string;
  headRefOid: string;
  baseRefName: string;
  createdAt: string;
  [field: string]: unknown;
}

export interface FakeGithub {
  prs: Record<string, FakePr>;
  refuse: Record<string, string>;
  inbox: { review: object[]; mine: object[] };
  diffs: Record<string, string>;
  reviews: { url: string; event: string; [field: string]: unknown }[];
  calls: string[][];
}

const SCRIPT = `#!${process.execPath}
const fs = require('node:fs');
const file = __dirname + '/github.json';
const github = JSON.parse(fs.readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
const save = () => fs.writeFileSync(file, JSON.stringify(github));
const repo = require('node:path').basename(process.cwd());
const urlOf = (ref) => /^\\d+$/.test(ref) ? 'https://github.com/acme/' + repo + '/pull/' + ref : ref;

if (args[0] === 'repo') console.log('acme/' + repo);
else if (args[0] === 'pr' && args[1] === 'view') console.log(JSON.stringify(github.prs[urlOf(args[2])]));
else if (args[0] === 'pr' && args[1] === 'diff') console.log(github.diffs[urlOf(args[2])]);
else if (args[0] === 'api' && args[1].endsWith('/reviews')) {
  const [, owner, name, , number] = args[1].split('/');
  const url = 'https://github.com/' + owner + '/' + name + '/pull/' + number;
  if (github.refuse[url]) {
    console.log(JSON.stringify({ errors: [github.refuse[url]] }));
    console.error('gh: Unprocessable Entity (HTTP 422)');
    process.exit(1);
  }
  github.reviews.push({ url, ...JSON.parse(fs.readFileSync(0, 'utf8')) });
  save();
} else if (args[0] === 'pr' && args[1] === 'merge') {
  const url = urlOf(args[2]);
  github.calls.push(args);
  const refused = github.refuse[url];
  if (!refused) Object.assign(github.prs[url], { state: 'MERGED', mergedAt: new Date().toISOString() });
  save();
  if (refused) { console.error(refused); process.exit(1); }
} else if (args[0] === 'pr' && args[1] === 'edit') {
  github.prs[urlOf(args[2])].baseRefName = args[args.indexOf('--base') + 1];
  save();
} else if (args.includes('graphql')) {
  const query = args.find((arg) => arg.startsWith('query=')) || '';
  const data = { viewer: { login: 'me' } };
  for (const [, alias, url] of query.matchAll(/(q\\d+): resource\\(url: "([^"]*)"/g))
    data[alias] = github.prs[url] || null;
  for (const [, alias, branch] of query.matchAll(/(\\w+): repository\\([^)]*\\) {\\s*pullRequests\\(headRefName: "([^"]*)"/g))
    data[alias] = { pullRequests: { nodes: Object.values(github.prs).filter((pr) => pr.headRefName === branch) } };
  for (const alias of ['review', 'mine'])
    if (query.includes(alias + ': search')) data[alias] = { nodes: github.inbox[alias] };
  if (query.includes('viewerLatestReview {')) {
    const states = { APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED', COMMENT: 'COMMENTED' };
    const url = args.find((arg) => arg.startsWith('url=')).slice('url='.length);
    const reviews = github.reviews.filter((review) => review.url === url);
    const last = reviews.at(-1);
    data.resource = {
      state: 'OPEN',
      headRefOid: github.prs[url].headRefOid,
      viewerLatestReview: last ? { id: 'review-' + reviews.length, state: states[last.event], commit: { oid: last.commit_id } } : null,
    };
  }
  console.log(JSON.stringify({ data }));
} else process.exit(1);
`;

export async function fakeGithub(home: string, prs: FakePr[]) {
  const bin = path.join(home, 'fake-gh');
  const file = path.join(bin, 'github.json');
  await mkdir(bin);
  await writeFile(path.join(bin, 'gh'), SCRIPT);
  await chmod(path.join(bin, 'gh'), 0o755);
  const read = async () =>
    JSON.parse(await readFile(file, 'utf8')) as FakeGithub;
  const save = (github: FakeGithub) => writeFile(file, JSON.stringify(github));
  await save({
    prs: Object.fromEntries(prs.map((pr) => [pr.url, pr])),
    refuse: {},
    inbox: { review: [], mine: [] },
    diffs: {},
    reviews: [],
    calls: [],
  });
  return {
    bin,
    read,
    async change(update: (github: FakeGithub) => void) {
      const github = await read();
      update(github);
      await save(github);
    },
  };
}
