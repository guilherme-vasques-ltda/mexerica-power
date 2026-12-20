// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readFileSync } from 'node:fs'

import yaml from 'js-yaml'

import { checkedConfigPath, CLI_CONFIG_PATH } from '../../cli-config-path.ts'
import { signIns } from '../../mexerica/unnamed-sign-in.ts'

import { LOCAL_AGENT_PROVIDERS, probeFailure } from './agent-cli.ts'
import { LOCAL_AGENT_NAMES as NAMES } from './providers.ts'

import type { LocalAgentProvider } from './agent-cli.ts'
import type { LocalAgentState, LocalRuntimeState } from './controller-types.ts'
import type { SignInFile } from '../../mexerica/unnamed-sign-in.ts'

/**
 * What `nuphos login` leaves in cli.yaml: the token, or the keychain item
 * holding it, with the backend that issued it.
 */
export type CliConfig = SignInFile | null

export function readCliConfig(): CliConfig {
  const file = checkedConfigPath(CLI_CONFIG_PATH)

  try {
    return yaml.load(readFileSync(file, 'utf8')) as CliConfig
  } catch {
    return null
  }
}

/**
 * The CLI's session on the backend `api`: the token in cli.yaml, only if
 * `api` is the backend saved with it (mexerica/unnamed-sign-in.ts), or the
 * launch token while cli.yaml still names the keychain item the CLI read it
 * from. Tokens are opaque here: a device-login or agent token (`nup_…`) is
 * not a JWT.
 */
export function cliSessionToken(
  cfg: CliConfig,
  launch: { token: string | null; keychainAccount: string | undefined },
  api: string,
): string | null {
  let saved: string | undefined

  try {
    saved = signIns(cfg, api).active?.token
  } catch {
    // A file that does not read as sign-ins holds no session.
  }
  if (saved) return saved

  return launch.token && cfg?.keychainAccount && cfg.keychainAccount === launch.keychainAccount
    ? launch.token
    : null
}

/** The session of a host launched with `launchToken`, as cli.yaml has it at each call. */
export function cliSession(launchToken: string | null, api: () => string): () => string | null {
  const launch = { token: launchToken, keychainAccount: readCliConfig()?.keychainAccount }

  return () => cliSessionToken(readCliConfig(), launch, api())
}

/** Whose agents this host runs, from `/auth/me`; an agent token may not run a computer. */
export function hostOwner(
  me: { id?: unknown; cliToken?: { kind?: unknown } } | null,
): { userId: string } | { error: string } {
  if (me?.cliToken?.kind === 'agent') {
    return {
      error:
        "An agent token cannot run this computer's runtimes. Sign in as yourself (`nuphos login --device`, then Approve as me), or join with `nuphos agent --join <token>`.",
    }
  }

  return typeof me?.id === 'string' && me.id
    ? { userId: me.id }
    : { error: 'Not signed in; run `nuphos login`, or join with `nuphos agent --join <token>`.' }
}

/** One status line per bundled agent for CLI console output. */
export function formatRuntimeSummary(agents: LocalRuntimeState['agents']): string {
  return LOCAL_AGENT_PROVIDERS.filter((p) => p !== 'custom')
    .map((provider) => {
      const agent = agents[provider]
      let detail = 'starting…'

      if (agent.online && agent.cli?.installed && agent.cli.loggedIn === false)
        detail = 'not signed in; run `nuphos agent` in a terminal to sign in'
      else if (agent.online) detail = 'online'
      else if (agent.error) detail = agent.error
      else if (!agent.available) detail = 'not bundled for this computer'

      return `  ${NAMES[provider]}: ${detail}`
    })
    .join('\n')
}

const needsRecheck = ({ available, adopted, online, cli }: LocalAgentState) =>
  (online && cli?.installed === true && !cli.loggedIn) ||
  (available && adopted && Boolean(probeFailure(cli)))

/**
 * Providers and instances `nuphos agent` re-probes periodically: signed-out installed CLIs
 * (waiting for a terminal login) and probe failures such as an outdated CLI (waiting for an
 * upgrade), never CLIs that are simply absent from this host.
 */
export function watchRefreshTargets(state: Pick<LocalRuntimeState, 'agents' | 'instances'>): {
  providers: LocalAgentProvider[]
  instanceIds: string[]
} {
  const providers = LOCAL_AGENT_PROVIDERS.filter((p) => needsRecheck(state.agents[p]))
  const instanceIds = (state.instances ?? [])
    .filter(needsRecheck)
    .map(({ instanceId }) => instanceId)

  return { providers, instanceIds }
}
