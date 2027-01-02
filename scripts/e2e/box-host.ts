// A Box of this account whose machine is this one: the same program a real Box runs, joined with
// the token the backend gave it, and the fixture agent as its Claude Code.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { client } from './binding-access-scenarios.ts'
import { instaboxExec } from './instabox-stub.ts'
import { artifacts, spawn, stop, until, withoutAgentClis } from './processes.ts'
import { DESKTOP_DIR, fixtureBundle, signedInAgent } from './second-computer.ts'

import type { Stack } from './stack.ts'

type Runtime = { id: string; provider: string; local?: { box?: unknown; online?: boolean } }

/** Before `startStack({ boxes: true, freeBox: true })`; the result starts the Box's host and answers its agent's runtime. */
export function awaitBox(onStarted?: (stopHost: () => Promise<void>) => void) {
  let joinToken = ''

  instaboxExec.onRun = (_cmd, envs) => {
    joinToken ||= envs.NUPHOS_JOIN_TOKEN ?? ''

    return 0
  }

  return async (stack: Stack): Promise<string> => {
    await until('the Box to be asked to join', async () => joinToken, 180_000)
    const api = client(stack.apiUrl, stack.token)
    const { id } = (await api('GET', '/auth/me')).body as { id: string }
    const agent = signedInAgent(id)
    const home = join(artifacts, 'box-home')
    const agentHome = join(home, '.nuphos-agent')

    mkdirSync(agentHome, { recursive: true })
    agent.prepare(home, agentHome)
    const host = spawn('box-host', ['node', join(DESKTOP_DIR, 'build', 'e2e-host.mjs')], {
      env: {
        HOME: home,
        PATH: `${join(home, '.local', 'bin')}:${withoutAgentClis(process.env.PATH ?? '')}`,
        NUPHOS_AGENT_HOME: agentHome,
        NUPHOS_LOCAL_RUNTIME_DIR: fixtureBundle(stack, 'box', join(artifacts, 'release')),
        NUPHOS_API_URL: stack.apiUrl,
        NUPHOS_JOIN_TOKEN: joinToken,
      },
    })

    onStarted?.(() => stop(host))
    let runtime: Runtime | undefined

    await until(
      'the agent on the Box to be online',
      async () => {
        const { runtimes } = (await api('GET', `/teams/${stack.teamId}/agent-runtimes`)).body as {
          runtimes: Runtime[]
        }

        runtime = runtimes.find(
          (one) => one.provider === 'claude-code' && one.local?.box && one.local.online,
        )

        return runtime
      },
      180_000,
    )

    return runtime!.id
  }
}
