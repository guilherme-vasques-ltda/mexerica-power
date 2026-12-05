// Adapted from Tucano's `opencodeQuota` (src/core/engines/opencode-v2.ts, Apache-2.0). See NOTICE.
//
// OpenCode Go reports its allowance (a rolling 5-hour window, the week and the
// month) two ways, and this asks whichever the agent's sign-in can use:
// - OpenCode 2.x answers its own `/api/experimental/usage/limits` for the
//   OpenCode Console workspace it is signed in to; its credential stays inside it.
// - An OpenCode Go API key, as OpenCode 1.x keeps it in its auth.json, is read in
//   place and asks OpenCode's `/zen/go/v1/usage` itself.
// One program text for both callers: the cloud runtime's usage probe and a
// Desktop or CLI-host computer reading its own agent, so the two cannot drift.
// It defines `opencodeUsage(command)`, which resolves to `{ usage, plan, accountKey? }`
// in OpenCode 2's shape or to `{ error, asked? }`; it imports nothing beyond Node.
export const OPENCODE_USAGE_PATH = '/api/experimental/usage/limits'
export const OPENCODE_GO_USAGE_URL = 'https://opencode.ai/zen/go/v1/usage'

export const OPENCODE_USAGE = String.raw`
async function opencodeUsage(command) {
  const { execFile } = await import('node:child_process');
  const { readFile } = await import('node:fs/promises');
  const { homedir } = await import('node:os');
  const { join } = await import('node:path');
  // A Windows .cmd or .bat starts only through cmd.exe, which would read the line itself, so
  // that CLI is never run here and only a key is read.
  const shim = /\.(cmd|bat)$/i.test(command);
  const run = (args, timeout) => new Promise(resolve =>
    execFile(command, args, { timeout, shell: false, windowsHide: true, maxBuffer: 1024 * 1024 },
      (error, stdout) => resolve({ error, stdout: String(stdout || '') })));
  // Only the three meters leave the agent, each rebuilt from what it should hold.
  const meters = (source, limitedOf) => {
    const go = {};
    for (const name of ['rolling', 'weekly', 'monthly']) {
      const meter = source && source[name];
      if (!meter || typeof meter.percent !== 'number' || !Number.isFinite(meter.percent)) continue;
      const at = meter.resetsAt;
      const reset = typeof at === 'number' || typeof at === 'string' ? new Date(at) : null;
      go[name] = {
        percent: meter.percent,
        limited: limitedOf(meter) === true,
        ...(reset && Number.isFinite(reset.getTime()) ? { resetsAt: reset.toISOString() } : {}),
      };
    }
    return Object.keys(go).length ? go : null;
  };
  // OpenCode 1.x has no api command and would read the word as a project to open.
  const version = shim ? { error: true } : await run(['--version'], 3000);
  const v2 = !version.error && parseInt(version.stdout.trim().replace(/^v/, ''), 10) >= 2;
  if (v2) {
    const answer = await run(['api', '--standalone', 'GET', '${OPENCODE_USAGE_PATH}'], 9000);
    // A refusal still prints a body, so only a clean exit carries the limits.
    if (answer.error) return { error: answer.error.killed ? 'OpenCode did not answer in time' : 'OpenCode could not read its usage' };
    let body;
    try { body = JSON.parse(answer.stdout); } catch { return { error: 'OpenCode reported unreadable usage' }; }
    const data = body && body.data;
    if (!data || typeof data !== 'object') return { error: 'OpenCode reports usage only for OpenCode Go, signed in to OpenCode Console', asked: true };
    if (!data.go) return { error: 'No OpenCode Go subscription in this OpenCode Console workspace', asked: true };
    const go = meters(data.go, meter => meter.limited);
    if (!go) return { error: 'OpenCode reported unreadable usage' };
    // The workspace names the allowance; only its hash leaves the agent.
    const workspace = data.workspace && typeof data.workspace.id === 'string' ? data.workspace.id : '';
    const { createHash } = await import('node:crypto');
    const accountKey = workspace && createHash('sha256').update('opencode:' + workspace).digest('hex').slice(0, 20);
    return { usage: { go }, plan: 'go', ...(accountKey ? { accountKey } : {}) };
  }
  // The agent runs with HOME as its own home and no XDG override, on every platform.
  // A parse error quotes the file, so neither error leaves this reader.
  let auth = null;
  try { auth = JSON.parse(await readFile(join(homedir(), '.local', 'share', 'opencode', 'auth.json'), 'utf8')); } catch {}
  const entry = auth && (auth['opencode-go'] || auth.opencode);
  const key = entry && entry.type === 'api' && typeof entry.key === 'string' ? entry.key : '';
  if (!key) return { error: 'OpenCode reports usage only for OpenCode Go' };
  let response;
  try {
    response = await fetch('${OPENCODE_GO_USAGE_URL}', {
      headers: { authorization: 'Bearer ' + key, accept: 'application/json' },
      // The key goes to this address only: a redirect is refused, never followed.
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return { error: 'OpenCode Go did not answer' };
  }
  // Go refuses a key whose account does not subscribe to it.
  if (response.status === 403) return { error: 'No OpenCode Go subscription on this OpenCode key', asked: true };
  // Not 'Sign in required': the agent may still run on another provider it is signed in to.
  if (!response.ok) return { error: 'OpenCode Go refused the key (HTTP ' + response.status + ')', asked: true };
  const body = await response.json().catch(() => null);
  const usage = body && body.usage;
  if (!usage || typeof usage !== 'object') return { error: 'OpenCode reported unreadable usage', asked: true };
  const go = meters(usage, meter => meter.status === 'rate-limited');
  if (!go) return { error: 'OpenCode reported unreadable usage', asked: true };
  return { usage: { go }, plan: 'go' };
}
`
