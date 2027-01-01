import assert from 'node:assert/strict';
import test from 'node:test';
import { wakeRecovery } from '../ops/abvm-recovery-scheduler.mjs';

const now = Date.parse('2027-01-01T17:45:00Z');
const run = (minutesAgo, status = 'completed') => ({
  head_branch: 'main',
  status,
  created_at: new Date(now - minutesAgo * 60_000).toISOString(),
});

function github(runs, { historyStatus = 200, dispatchStatus = 204 } = {}) {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    return options.method === 'POST'
      ? new Response(null, { status: dispatchStatus })
      : Response.json({ workflow_runs: runs }, { status: historyStatus });
  };
  return { calls, fetch };
}

test('a missing GitHub heartbeat wakes only the bounded recovery workflow on main', async () => {
  const { calls, fetch } = github([run(70), run(125)]);
  assert.equal(await wakeRecovery('test-token', now, fetch), 'recovery-requested');
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/daily-source-recovery\.yml\/runs\?branch=main&per_page=20$/);
  assert.equal(calls[1].url, 'https://api.github.com/repos/P00NSMASHER/abvmschoolstarworld/actions/workflows/daily-source-recovery.yml/dispatches');
  assert.equal(calls[1].options.method, 'POST');
  assert.deepEqual(JSON.parse(calls[1].options.body), { ref: 'main' });
  assert.equal(calls[1].options.redirect, 'error');
});

test('a recent run or an older queued run prevents duplicate recovery', async () => {
  const recent = github([run(90), run(69)]);
  assert.equal(await wakeRecovery('test-token', now, recent.fetch), 'recent-recovery-run');
  const active = github([run(80), run(100, 'queued')]);
  assert.equal(await wakeRecovery('test-token', now, active.fetch), 'recovery-already-active');
  assert.equal(recent.calls.length, 1);
  assert.equal(active.calls.length, 1);
});

test('missing, unauthorized, or incomplete evidence never dispatches', async () => {
  const unauthorized = github([run(80)], { historyStatus: 403 });
  await assert.rejects(wakeRecovery('', now, unauthorized.fetch), /Missing GitHub/);
  assert.equal(unauthorized.calls.length, 0);
  await assert.rejects(wakeRecovery('test-token', now, unauthorized.fetch), /HTTP 403/);
  assert.equal(unauthorized.calls.length, 1);

  for (const history of [[], [{ ...run(80), head_branch: 'other' }], [run(80, 'unknown')]]) {
    const invalid = github(history);
    await assert.rejects(wakeRecovery('test-token', now, invalid.fetch), /incomplete recovery history/);
    assert.equal(invalid.calls.length, 1);
  }
});

test('an unsuccessful dispatch is reported without retrying the POST', async () => {
  const { calls, fetch } = github([run(80)], { dispatchStatus: 403 });
  await assert.rejects(wakeRecovery('test-token', now, fetch), /dispatch returned HTTP 403/);
  assert.equal(calls.length, 2);
});
