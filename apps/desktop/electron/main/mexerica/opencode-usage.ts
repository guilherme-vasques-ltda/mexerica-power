import { spawn } from 'node:child_process'

import { OPENCODE_USAGE } from '../../../../backend/src/mexerica/opencode-usage-program.ts'

const USAGE_TIMEOUT_MS = 25_000
const MAX_USAGE_CHARS = 200_000

/**
 * OpenCode's OpenCode Go allowance, read in the agent's home so it reads the account this
 * agent signed in to — the same program the cloud runtime's usage probe runs. Nothing is
 * reported when OpenCode cannot tell: usage is decoration, never a reason to call the agent
 * broken, and the key it may read never reaches a log.
 */
export function readOpenCodeUsage(env: NodeJS.ProcessEnv): Promise<unknown> {
  const home = env.NUPHOS_AGENT_HOME ?? env.HOME
  const program = `${OPENCODE_USAGE}
process.stdout.write(JSON.stringify(await opencodeUsage(process.env.NUPHOS_AGENT_EXECUTABLE || 'opencode')))`

  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', program], {
      // Node's homedir() reads USERPROFILE on Windows, which still names the person's own profile.
      env: { ...env, ...(home ? { USERPROFILE: home } : {}), ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    })
    let output = ''
    const timer = setTimeout(() => child.kill(), USAGE_TIMEOUT_MS)

    child.on('error', () => {
      clearTimeout(timer)
      resolve(undefined)
    })
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString()
      if (output.length > MAX_USAGE_CHARS) child.kill()
    })
    child.on('close', () => {
      clearTimeout(timer)
      try {
        const answer = JSON.parse(output) as { usage?: unknown } | null

        resolve(
          answer && typeof answer === 'object' && 'usage' in answer ? answer.usage : undefined,
        )
      } catch {
        resolve(undefined)
      }
    })
  })
}
