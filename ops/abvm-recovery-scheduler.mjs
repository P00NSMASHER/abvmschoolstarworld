const workflowUrl = 'https://api.github.com/repos/P00NSMASHER/abvmschoolstarworld/actions/workflows/daily-source-recovery.yml';
const recentRunWindowMs = 70 * 60 * 1000;
const knownStatuses = new Set(['completed', 'queued', 'in_progress', 'pending', 'waiting', 'requested']);

export async function wakeRecovery(token, now = Date.now(), fetchGitHub = fetch) {
  if (!token) throw new Error('Missing GitHub Actions credential');
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'ABVM-Recovery-Scheduler',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const history = await fetchGitHub(`${workflowUrl}/runs?branch=main&per_page=20`, {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!history.ok) throw new Error(`GitHub recovery history returned HTTP ${history.status}`);
  const { workflow_runs: runs } = await history.json();
  if (!Array.isArray(runs) || runs.length === 0 || !runs.every(run =>
    run?.head_branch === 'main' && knownStatuses.has(run.status) && Number.isFinite(Date.parse(run.created_at)))) {
    throw new Error('GitHub returned incomplete recovery history');
  }
  if (runs.some(run => run.status !== 'completed')) return 'recovery-already-active';
  if (runs.some(run => now - Date.parse(run.created_at) < recentRunWindowMs)) return 'recent-recovery-run';

  const dispatch = await fetchGitHub(`${workflowUrl}/dispatches`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main' }),
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!dispatch.ok) throw new Error(`GitHub recovery dispatch returned HTTP ${dispatch.status}`);
  return 'recovery-requested';
}

export default {
  async scheduled(_controller, env) {
    console.log(await wakeRecovery(env.ABVM_GITHUB_ACTIONS_TOKEN));
  },
};
