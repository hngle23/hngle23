import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_DIR = path.join(__dirname, 'data');
const OUTPUT_PATH = path.join(DATA_DIR, 'github.json');
const GRAPHQL_URL = 'https://api.github.com/graphql';

async function graphql(token, query, variables) {
  const res = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'github-profile-readme-cards'
    },
    body: JSON.stringify({ query, variables })
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub GraphQL HTTP ${res.status}: ${body.slice(0, 300)}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`GitHub GraphQL error: ${json.errors.map((e) => e.message).join('; ')}`);
  }
  return json.data;
}

const OVERVIEW_QUERY = `
  query ProfileOverview($login: String!) {
    user(login: $login) {
      login
      followers {
        totalCount
      }
      repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
        totalCount
      }
      pullRequests {
        totalCount
      }
      issues {
        totalCount
      }
      contributionsCollection {
        totalCommitContributions
        restrictedContributionsCount
        totalPullRequestContributions
        totalIssueContributions
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
              contributionLevel
              weekday
            }
          }
        }
      }
    }
  }
`;

const REPOS_PAGE_QUERY = `
  query ProfileRepos($login: String!, $cursor: String) {
    user(login: $login) {
      repositories(
        ownerAffiliations: OWNER
        isFork: false
        privacy: PUBLIC
        first: 100
        after: $cursor
        orderBy: { field: STARGAZERS, direction: DESC }
      ) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          name
          stargazerCount
          languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
            edges {
              size
              node {
                name
                color
              }
            }
          }
        }
      }
    }
  }
`;

async function main() {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    console.log('GITHUB_TOKEN is not set. Skipping GitHub GraphQL fetch (renderer will use sample data if no cached data exists).');
    return;
  }

  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const username = config.username?.trim();
  if (!username) {
    throw new Error('Missing "username" in profile/config.json');
  }

  console.log(`Fetching public GitHub data for @${username}...`);
  const overview = await graphql(token, OVERVIEW_QUERY, { login: username });
  const user = overview.user;
  if (!user) {
    throw new Error(`GitHub user "${username}" not found.`);
  }

  let stars = 0;
  const languageMap = new Map();
  let cursor = null;
  let hasNextPage = true;

  while (hasNextPage) {
    const page = await graphql(token, REPOS_PAGE_QUERY, { login: username, cursor });
    const repoConn = page.user?.repositories;
    if (!repoConn) break;

    for (const repo of repoConn.nodes || []) {
      stars += repo.stargazerCount || 0;
      for (const edge of repo.languages?.edges || []) {
        const name = edge.node?.name;
        const size = edge.size || 0;
        if (!name || size <= 0) continue;
        const existing = languageMap.get(name) || { name, size: 0, color: edge.node?.color || null };
        existing.size += size;
        if (!existing.color && edge.node?.color) existing.color = edge.node.color;
        languageMap.set(name, existing);
      }
    }

    hasNextPage = Boolean(repoConn.pageInfo?.hasNextPage);
    cursor = repoConn.pageInfo?.endCursor || null;
  }

  const totalLangBytes = Array.from(languageMap.values()).reduce((sum, l) => sum + l.size, 0);
  const languages = Array.from(languageMap.values())
    .sort((a, b) => b.size - a.size)
    .map((lang) => ({
      name: lang.name,
      size: lang.size,
      color: lang.color,
      percentage: totalLangBytes > 0 ? (lang.size / totalLangBytes) * 100 : 0
    }));

  const contrib = user.contributionsCollection;
  const commits =
    (contrib.totalCommitContributions || 0) + (contrib.restrictedContributionsCount || 0);

  const payload = {
    fetchedAt: new Date().toISOString(),
    username: user.login,
    stats: {
      commits,
      prs: user.pullRequests?.totalCount ?? contrib.totalPullRequestContributions ?? 0,
      issues: user.issues?.totalCount ?? contrib.totalIssueContributions ?? 0,
      stars,
      repos: user.repositories?.totalCount ?? 0,
      followers: user.followers?.totalCount ?? 0
    },
    languages,
    calendar: {
      totalContributions: contrib.contributionCalendar.totalContributions,
      weeks: contrib.contributionCalendar.weeks
    }
  };

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(OUTPUT_PATH, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`Saved GitHub data to ${path.relative(process.cwd(), OUTPUT_PATH)}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
