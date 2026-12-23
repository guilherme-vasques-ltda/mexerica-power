// The AI key of this computer's terminal, used by its own Claude Code, Codex and Pi (MEP-1735).
// Asked once per account on this computer; what the person connected in the app always comes first.
// The agents get a key of the loopback relay; the real one stays in this process (relay.ts), which
// adds it only while a session answers the person's own request (grants.ts).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { TERMINAL_KEY_AGENTS } from '../../../shared/mexerica/terminal-key.ts'
import { userDir } from '../../main/local-runtime/controller-types.ts'
import { readVaultRef } from '../../main/local-runtime/vault-token.ts'

import { hostsOf, terminalLogin } from './find.ts'
import { followOwnRequests, TerminalKeyGrants } from './grants.ts'
import { applyRelay, clearRelay, relayEnv } from './homes.ts'
import { createTerminalKeyRelay } from './relay.ts'

import type { TerminalKeyAgent, TerminalKeyState } from '../../../shared/mexerica/terminal-key.ts'
import type {
  LocalRuntimeControllerDeps,
  RuntimeProcess,
} from '../../main/local-runtime/controller-types.ts'
import type { TunnelClientDeps } from '../../main/local-runtime/tunnel-streams.ts'
import type { TerminalLogin } from './find.ts'

type Connect = TunnelClientDeps['connectRuntime']
type Live = { agent: TerminalKeyAgent; url: string; key: string; login: TerminalLogin }
type Steps = Pick<LocalRuntimeControllerDeps, 'prepareAgentHome' | 'probeCli' | 'createProcess'>

const isTerminalKeyAgent = (provider: string): provider is TerminalKeyAgent =>
  (TERMINAL_KEY_AGENTS as readonly string[]).includes(provider)

export function createTerminalKey(deps: {
  dataDir: () => string
  /** The signed-in account. */
  account: () => string | null
  /** Whether the server says whose request each prompt is; without it nothing is asked or used. */
  serverMarks: () => Promise<boolean>
  fetch?: typeof fetch
}) {
  const grants = new TerminalKeyGrants()
  const relay = createTerminalKeyRelay(grants, deps.fetch)
  /** By agent home: a terminal login that could stand in, as its last probe found. */
  const found = new Map<string, { agent: TerminalKeyAgent; login: TerminalLogin }>()
  /** By agent home: what its running agent uses. */
  const live = new Map<string, Live>()

  const choiceFile = (userId: string) => userDir(deps.dataDir(), userId, 'terminal-key.json')
  const choiceOf = (userId: string): TerminalKeyState['choice'] => {
    try {
      const { choice } = JSON.parse(readFileSync(choiceFile(userId), 'utf8')) as {
        choice?: unknown
      }

      return choice === 'allow' || choice === 'deny' ? choice : undefined
    } catch {
      return undefined
    }
  }
  /** The account whose own agent has this home; an added agent keeps only its own sign-in. */
  const ownerOf = (agentHome: string) => {
    const userId = deps.account()

    return userId && path.dirname(agentHome) === userDir(deps.dataDir(), userId) ? userId : null
  }

  async function state(): Promise<TerminalKeyState> {
    const userId = deps.account()

    if (!userId || !(await deps.serverMarks()) || deps.account() !== userId) return { found: [] }
    const choice = choiceOf(userId)

    return {
      found: [...found]
        .filter(([home]) => ownerOf(home) === userId)
        .map(([, { agent, login }]) => ({ agent, hosts: hostsOf(login) })),
      ...(choice ? { choice } : {}),
    }
  }

  function wrapProcess(process: RuntimeProcess): RuntimeProcess {
    let release: (() => void) | undefined
    const end = () => {
      release?.()
      release = undefined
    }

    process.onExit(end)

    return {
      ...process,
      start: async (options) => {
        end()
        const { provider, agentHome } = options
        const userId = ownerOf(agentHome)
        const entry = found.get(agentHome)

        if (
          !provider ||
          !isTerminalKeyAgent(provider) ||
          !userId ||
          !entry ||
          choiceOf(userId) !== 'allow'
        )
          return process.start(options)
        const held = await relay.hold(entry.login)
        const using = { agent: provider, url: held.url, key: held.key, login: entry.login }

        release = () => {
          held.release()
          if (live.get(agentHome) === using) live.delete(agentHome)
        }
        try {
          applyRelay(provider, agentHome, held.url, entry.login)
          live.set(agentHome, using)

          return await process.start({
            ...options,
            secretEnv: {
              ...options.secretEnv,
              ...relayEnv(provider, held.url, held.key, entry.login),
            },
          })
        } catch (error) {
          end()
          throw error
        }
      },
      stop: () => {
        end()

        return process.stop()
      },
      onExit: (listener) => process.onExit(listener),
    }
  }

  return {
    state,
    /** Saves the answer and ends what a refused key was doing; the caller restarts the agents. */
    async choose(allow: boolean): Promise<TerminalKeyState> {
      const userId = deps.account()

      if (!userId) throw new Error('Not signed in')
      if (!allow) {
        grants.clear()
        for (const { key } of live.values()) relay.revoke(key)
        live.clear()
      }
      mkdirSync(userDir(deps.dataDir(), userId), { recursive: true, mode: 0o700 })
      writeFileSync(choiceFile(userId), JSON.stringify({ choice: allow ? 'allow' : 'deny' }), {
        mode: 0o600,
      })

      return state()
    },
    /** The runtime's own steps, with the terminal's key standing in for a missing sign-in. */
    steps: (inner: Steps): Steps => ({
      prepareAgentHome: (provider, dir, workspace, env) => {
        const home = inner.prepareAgentHome(provider, dir, workspace, env)

        if (!home || !isTerminalKeyAgent(provider)) return home
        const using = live.get(home)

        // A check while the agent runs rewrites its files: they keep pointing at the relay.
        if (using) applyRelay(provider, home, using.url, using.login)
        else clearRelay(provider, home)

        return home
      },
      probeCli: async (provider, env, agentHome) => {
        const cli = await inner.probeCli(provider, env, agentHome)

        if (!agentHome || !isTerminalKeyAgent(provider)) return cli
        const userId = ownerOf(agentHome)
        const free =
          cli.installed &&
          cli.loggedIn === false &&
          !cli.customProvider &&
          !(provider === 'claude-code' && readVaultRef(path.dirname(agentHome)))
        const login = userId && free ? terminalLogin(provider, env) : undefined

        if (!userId || !login) {
          found.delete(agentHome)

          return cli
        }
        found.set(agentHome, { agent: provider, login })

        return cli.installed && choiceOf(userId) === 'allow'
          ? { ...cli, loggedIn: true, customProvider: hostsOf(login).join(', ') }
          : cli
      },
      createProcess: () => wrapProcess(inner.createProcess()),
    }),
    /** What a model probe needs to list this agent's models; it can spend nothing. */
    probe(agentHome: string) {
      const using = live.get(agentHome)

      return using
        ? { env: relayEnv(using.agent, using.url, using.key, using.login), models: [] }
        : undefined
    },
    /** Every agent's socket: the mark is read here and never passed on. */
    wrapConnect(connect: Connect): Connect {
      return (purpose, provider, instanceId) => {
        const socket = connect(purpose, provider, instanceId)

        return (
          socket &&
          followOwnRequests(
            socket,
            grants,
            deps.account,
            () => !instanceId && [...live.values()].some(({ agent }) => agent === provider),
          )
        )
      }
    },
    close() {
      grants.clear()
      relay.close()
    },
  }
}

export type TerminalKey = ReturnType<typeof createTerminalKey>
