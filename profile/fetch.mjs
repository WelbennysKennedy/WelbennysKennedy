// Reads public GitHub data and saves it to profile/data/github.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const here = new URL('./', import.meta.url);
const { username } = JSON.parse(await readFile(new URL('config.json', here)));
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('No GITHUB_TOKEN set: skipping the fetch. Cards will use sample data.');
  process.exit(0);
}

async function gql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.errors || !body.data?.user) {
    throw new Error(`GitHub API ${res.status}: ${JSON.stringify(body.errors ?? body.message ?? body)}`);
  }
  return body.data.user;
}

const base = await gql(`query($login:String!){ user(login:$login){
  createdAt followers{totalCount} pullRequests{totalCount} issues{totalCount}
  contributionsCollection{ contributionCalendar{ totalContributions
    weeks{ contributionDays{ date weekday contributionCount contributionLevel } } } }
} }`, { login: username });

// Commits are counted per calendar year, because the API allows one year per query.
const now = new Date();
let commits = 0;
for (let y = new Date(base.createdAt).getUTCFullYear(); y <= now.getUTCFullYear(); y++) {
  const u = await gql(`query($login:String!,$from:DateTime!,$to:DateTime!){ user(login:$login){
    contributionsCollection(from:$from,to:$to){ totalCommitContributions } } }`,
    { login: username, from: `${y}-01-01T00:00:00Z`, to: `${y}-12-31T23:59:59Z` });
  commits += u.contributionsCollection.totalCommitContributions;
}

// Own public repositories only; forks are left out.
let stars = 0, repos = 0, after = null;
const languages = {};
do {
  const { repositories: r } = await gql(`query($login:String!,$after:String){ user(login:$login){
    repositories(first:50,after:$after,ownerAffiliations:OWNER,isFork:false,privacy:PUBLIC){
      totalCount pageInfo{hasNextPage endCursor}
      nodes{ stargazerCount languages(first:20,orderBy:{field:SIZE,direction:DESC}){ edges{ size node{name} } } }
    } } }`, { login: username, after });
  repos = r.totalCount;
  for (const n of r.nodes) {
    stars += n.stargazerCount;
    for (const e of n.languages.edges) languages[e.node.name] = (languages[e.node.name] ?? 0) + e.size;
  }
  after = r.pageInfo.hasNextPage ? r.pageInfo.endCursor : null;
} while (after);

const levels = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
const cal = base.contributionsCollection.contributionCalendar;
const data = {
  stats: { commits, prs: base.pullRequests.totalCount, issues: base.issues.totalCount, stars, repos },
  followers: base.followers.totalCount,
  languages,
  total: cal.totalContributions,
  days: cal.weeks.flatMap((w, week) => w.contributionDays.map((d) => ({
    date: d.date, week, weekday: d.weekday, count: d.contributionCount, level: levels.indexOf(d.contributionLevel),
  }))),
};
await mkdir(new URL('data/', here), { recursive: true });
await writeFile(new URL('data/github.json', here), JSON.stringify(data, null, 1));
console.log(`Saved data for ${username}: ${data.total} contributions, ${repos} repos.`);
