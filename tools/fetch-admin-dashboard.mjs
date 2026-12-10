const repository = process.env.GITHUB_REPOSITORY;
const branch = process.env.GITHUB_REF_NAME;
const token = process.env.GITHUB_TOKEN;
if (!repository || !branch || !token) throw new Error('GITHUB_REPOSITORY, GITHUB_REF_NAME and GITHUB_TOKEN are required.');

const headers = {
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${token}`,
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'robotics-field-notes-deploy',
};
async function fetchJson(path) {
  const response = await fetch(`https://api.github.com/repos/${repository}${path}`, { headers, signal: AbortSignal.timeout(15000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`GitHub API ${response.status}${data.message ? `: ${data.message}` : ''}`);
  return data;
}
async function optional(load, fallback, errors, key) {
  try { return await load(); }
  catch (error) { errors[key] = error.message || 'GitHub API request failed'; return fallback; }
}

const errors = {};
const [commits, runs] = await Promise.all([
  optional(() => fetchJson(`/commits?sha=${encodeURIComponent(branch)}&per_page=10`), [], errors, 'commits'),
  optional(() => fetchJson(`/actions/runs?branch=${encodeURIComponent(branch)}&per_page=5`), { workflow_runs: [] }, errors, 'workflow_runs'),
]);
const result = {
  commits: commits.map((item) => ({
    commit: { message: item.commit?.message || '', author: { name: item.commit?.author?.name || '', date: item.commit?.author?.date || '' } },
    author: item.author ? { login: item.author.login } : null,
    html_url: item.html_url,
  })),
  workflow_runs: (runs.workflow_runs || []).map((item) => ({
    name: item.name, conclusion: item.conclusion, updated_at: item.updated_at, html_url: item.html_url,
  })),
  errors,
};
process.stdout.write(JSON.stringify(result));
