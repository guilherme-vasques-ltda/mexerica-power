// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The computer's own agents this host lists: one per provider, named by its provider, kept in
// agents.json until someone removes it. Added agents (instances.json) are named by an instance id.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import path from 'node:path'

import { LOCAL_AGENT_PROVIDERS } from './agent-cli.ts'
import { credentialsLeft, deleteAgentCredentials } from './agent-credentials.ts'
import { codexOwnerHome } from './agent-home.ts'
import { deleteClaudeKeychainEntry } from './claude-keychain.ts'
import { prepareHomeFor, userDir } from './controller-types.ts'
import { isAgent, providerAccount } from './custom-provider.ts'
import { agentHomeName } from './providers.ts'
import { configuredOpenCode, usedAgent } from './used-agent.ts'
import { writeVaultRef } from './vault-token.ts'

import type { LocalAgentProvider } from './agent-cli.ts'
import type { LocalRuntimeControllerDeps, LocalRuntimeState } from './controller-types.ts'

const FILE = 'agents.json'

// Mexerica: the runtime image sets this; its container is the whole computer, like a Box's.
const serverRuntime = () => process.env.MEXERICA_SERVER_RUNTIME === '1'

export type OwnAgentMethod = 'remove' | 'reset' | 'commit' | 'adopt'
/** The controller that runs the agents. */
export type OwnAgentHost = {
  /** Checks agents again, which starts a listed one that is not running. */
  refresh: (
    restart: boolean,
    providers: LocalAgentProvider[],
    signedIn?: boolean,
  ) => Promise<unknown>
  /** Runs `work` with an agent stopped; the next refresh starts it again if it is listed. */
  whileStopped: <T>(
    provider: LocalAgentProvider,
    work: () => Promise<T> | T,
  ) => Promise<T | undefined>
  state: () => Pick<LocalRuntimeState, 'agents'>
}

/** The listed providers; undefined before the first start that keeps a list. */
export function readOwnAgents(dir: string): LocalAgentProvider[] | undefined {
  try {
    const { agents } = JSON.parse(readFileSync(path.join(dir, FILE), 'utf8')) as {
      agents?: unknown
    }

    if (!Array.isArray(agents)) throw new Error('Invalid runtime inventory')

    return LOCAL_AGENT_PROVIDERS.filter((provider) => agents.includes(provider))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

/** Whether this list was already offered the Pi that answers through IA do Mexerica. */
function offeredPi(dir: string): boolean {
  try {
    return JSON.parse(readFileSync(path.join(dir, FILE), 'utf8')).piOffered === true
  } catch {
    return false
  }
}

/** `piOffered` stays once set, so a Pi someone removed is not listed again. */
export function writeOwnAgents(
  dir: string,
  agents: Iterable<LocalAgentProvider>,
  piOffered = offeredPi(dir),
): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, FILE)

  writeFileSync(
    `${file}.tmp`,
    JSON.stringify({ agents: [...agents], ...(piOffered ? { piOffered } : {}) }),
    { mode: 0o600 },
  )
  renameSync(`${file}.tmp`, file)
}

/** The entry named after Nuphos's own home, where Claude Code before 2.1.144 signs in. Never the
 *  computer's default one. */
const deleteOwnKeychainEntry = (provider: LocalAgentProvider, home: string) =>
  provider === 'claude-code'
    ? deleteClaudeKeychainEntry({ CLAUDE_SECURESTORAGE_CONFIG_DIR: home })
    : undefined

/**
 * A Box's whole computer is Nuphos's, so its Codex login, which the agent's home links to, is
 * Nuphos's to delete. On a person's computer it is their own CLI login: never touched.
 */
function deleteOwnerLogin(
  deps: LocalRuntimeControllerDeps,
  provider: LocalAgentProvider,
  env: NodeJS.ProcessEnv,
) {
  if (deps.ownsMachine && provider === 'codex')
    rmSync(path.join(codexOwnerHome(env), 'auth.json'), { force: true })
}

function ownProvider(provider: unknown): LocalAgentProvider {
  if (!LOCAL_AGENT_PROVIDERS.includes(provider as LocalAgentProvider))
    throw new Error('Invalid runtime provider')

  return provider as LocalAgentProvider
}

export class OwnAgents {
  private readonly listed: Set<LocalAgentProvider>
  private readonly deps: LocalRuntimeControllerDeps
  private readonly host: OwnAgentHost
  private readonly fixed: boolean
  private userId: string | null = null
  /**
   * A provider that is not listed is only read, so the app can offer the computer's own sign-in.
   * `fixed`: an added agent's controller, which lists its one provider.
   */
  constructor(
    deps: LocalRuntimeControllerDeps,
    host: OwnAgentHost,
    fixed?: readonly LocalAgentProvider[],
  ) {
    this.deps = deps
    this.host = host
    this.fixed = fixed !== undefined
    this.listed = new Set(fixed)
  }

  readonly has = (provider: LocalAgentProvider) => this.listed.has(provider)

  /**
   * Reads the list. The first start that keeps one adopts the agents signed in on this computer.
   * On a person's computer it also adopts those already used, and OpenCode, which needs no
   * sign-in, only when used or set up.
   */
  async load(userId: string | null): Promise<void> {
    this.userId = userId
    if (this.fixed) return
    this.listed.clear()
    if (!userId) return
    const dir = userDir(this.deps.dataDir(), userId)
    let listed = readOwnAgents(dir)

    if (!listed) {
      const env = await this.deps.userEnv()
      const adopted = await Promise.all(
        LOCAL_AGENT_PROVIDERS.map(async (provider) => {
          // A Box's removal before the list left the sessions behind: there only a sign-in counts.
          if (!this.deps.ownsMachine && !serverRuntime()) {
            if (usedAgent(dir, provider)) return true
            if (provider === 'opencode') return configuredOpenCode(dir)
          }
          const cli = await this.deps.probeCli(
            provider,
            env,
            prepareHomeFor(this.deps, provider, userId, env),
          )

          return cli.installed && cli.loggedIn === true
        }),
      )

      listed = LOCAL_AGENT_PROVIDERS.filter((_, index) => adopted[index])
      writeOwnAgents(dir, listed)
    }
    if (userId === this.userId) for (const provider of listed) this.listed.add(provider)
  }

  /** Lists the Pi this app carries, once, for whoever has IA do Mexerica to answer through it. */
  async offerPi(): Promise<void> {
    const { userId } = this

    if (!userId || !this.deps.bundle()?.adapters.pi) return
    const dir = userDir(this.deps.dataDir(), userId)

    if (offeredPi(dir) || !(await this.deps.offersPi?.().catch(() => false))) return
    const env = await this.deps.userEnv()
    const home = prepareHomeFor(this.deps, 'pi', userId, env)

    if (!(await this.deps.probeCli('pi', env, home)).installed || userId !== this.userId) return
    this.listed.add('pi')
    writeOwnAgents(dir, this.listed, true)
  }

  /** A request about the computer's own agent of a provider, which names it by its provider. */
  async request(method: OwnAgentMethod, provider: unknown, userId: string): Promise<unknown> {
    const agent = ownProvider(provider)

    if (method === 'remove') await this.remove(agent, userId)
    else if (method === 'reset') await this.reset(agent, userId)
    else if (method === 'adopt') await this.adopt(agent, userId)
    // A sign-in from Nuphos finished: listed signed in now rather than at the next check.
    else await this.host.refresh(false, [agent], true)

    return {}
  }

  private save(userId: string) {
    writeOwnAgents(userDir(this.deps.dataDir(), userId), this.listed)
  }

  /** Runs `work` with the agent stopped, then reads the computer's own CLI again, so the app can
   *  offer its sign-in. After a failure this also starts the agent again, and the failure of `work`
   *  is the one reported. */
  private async stoppedThenRefresh<T>(provider: LocalAgentProvider, work: () => Promise<T>) {
    const refresh = () => this.host.refresh(false, [provider])
    const result = await this.host.whileStopped(provider, work).catch(async (error: unknown) => {
      await refresh().catch(() => null)
      throw error
    })

    await refresh()

    return result
  }

  /** Unlists the agent for good and deletes its home and sessions, never the computer's own login. */
  private async remove(provider: LocalAgentProvider, userId: string) {
    const dir = userDir(this.deps.dataDir(), userId)
    const env = await this.deps.userEnv()

    // Before the stop: the status it sends must already leave the agent out.
    const wasListed = this.listed.delete(provider)

    await this.stoppedThenRefresh(provider, async () => {
      // First, and it can fail: then the agent is listed again, with all its files.
      try {
        await deleteOwnKeychainEntry(provider, path.join(dir, agentHomeName(provider)))
      } catch (error) {
        if (wasListed) this.listed.add(provider)
        // A removal of another agent may have saved the list without this one.
        this.save(userId)
        throw error
      }
      this.save(userId)
      // Async: a home can hold many files, and a sync delete would stall the tunnel.
      await rm(path.join(dir, agentHomeName(provider)), { recursive: true, force: true })
      await rm(path.join(dir, `openab-home-${provider}`), { recursive: true, force: true })
      if (provider === 'claude-code') writeVaultRef(dir, null)
      if (isAgent(provider)) await this.deps.providerKeys?.delete(providerAccount(dir, provider))
      deleteOwnerLogin(this.deps, provider, env)
    })
  }

  /** Signs the agent out but keeps it: its settings, sessions and workspace stay. */
  private async reset(provider: LocalAgentProvider, userId: string) {
    const env = await this.deps.userEnv()
    const home =
      prepareHomeFor(this.deps, provider, userId, env) ??
      userDir(this.deps.dataDir(), userId, agentHomeName(provider))
    const left = await this.stoppedThenRefresh(provider, async () => {
      // First, and it can fail: then nothing is signed out.
      await deleteOwnKeychainEntry(provider, home)
      deleteAgentCredentials(provider, home)
      deleteOwnerLogin(this.deps, provider, env)

      return credentialsLeft(provider, home, this.deps)
    })

    if (left) throw left
  }

  /** Lists the agent again with the sign-in the computer's own CLI has. */
  private async adopt(provider: LocalAgentProvider, userId: string) {
    if (!(await this.signedIn(provider, false)) || this.userId !== userId)
      throw new Error('The runtime is not signed in yet')
    this.listed.add(provider)
    this.save(userId)
    await this.host.refresh(true, [provider])
  }

  /** Checks an agent again, `restart` also restarting a listed one: whether it is signed in. */
  async signedIn(provider: LocalAgentProvider, restart: boolean): Promise<boolean> {
    await this.host.refresh(restart, [provider], restart)
    const { cli } = this.host.state().agents[provider]

    return cli?.installed === true && cli.loggedIn === true
  }
}
