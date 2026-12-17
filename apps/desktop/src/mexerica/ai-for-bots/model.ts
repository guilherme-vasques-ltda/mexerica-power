// What the AI for Bots screen says, worked out from the app's state so it can be tested apart.

import { LOCAL_AGENT_PROVIDERS } from '../../api/local-agent-providers.ts'
import { LINKED_LOGIN } from '../../views/settings/agentPresentation.ts'

import type { LocalRuntimeState } from '../../api/device-types.ts'
import type { LocalAgentProvider } from '../../api/local-agent-providers.ts'
import type { ConnectAiLink } from '../connect-ai/links.ts'
import type { LocalEngine } from '../engine/contract.ts'
import type { EngineUpdateStatus, EngineUpdatesState } from '../engine-updates/contract.ts'

export type NowStatus =
  | { kind: 'checking' }
  /** Mexerica AI, in the engine that comes with the app, answers for the Bots here. */
  | { kind: 'mexerica' }
  /** It comes with the app but is not turned on for this account yet. */
  | { kind: 'included' }
  | { kind: 'unavailable' }
  /** An AI account of the person's own, by its name. */
  | { kind: 'own'; name: string }
  /** No AI chosen here yet, and the engine is not offered: the choice is below. */
  | { kind: 'choose' }

type NowInput = {
  engineEnabled: boolean
  offer: { data: LocalEngine | null | undefined; isLoading: boolean; isError: boolean }
  links: ConnectAiLink[]
  cardName: (card: ConnectAiLink['card']) => string
}

export function nowStatus({ engineEnabled, offer, links, cardName }: NowInput): NowStatus {
  if (engineEnabled) {
    if (offer.isError) return { kind: 'unavailable' }
    if (!offer.data) return offer.isLoading ? { kind: 'checking' } : { kind: 'unavailable' }
    const ready = offer.data.profiles.filter((profile) => profile.primary && profile.ready)

    if (ready.some((profile) => profile.card === 'mexerica')) return { kind: 'mexerica' }
    const own = ready.at(0) ?? offer.data.profiles.find((profile) => profile.primary)

    return own ? { kind: 'own', name: own.label } : { kind: 'included' }
  }
  const link = links.at(0)

  return link ? { kind: 'own', name: cardName(link.card) } : { kind: 'choose' }
}

/** The Bots' own engine and the custom ACP program are not programs a person installed. */
export const PROGRAM_PROVIDERS = LOCAL_AGENT_PROVIDERS.filter(
  (provider): provider is Exclude<LocalAgentProvider, 'custom'> => provider !== 'custom',
)

/**
 * Each program by the name its maker gives it. Plain values rather than labels: the product's
 * brand rule must not rename a program a person installed (OpenCode stays OpenCode).
 */
export const PROGRAM_NAMES: Record<(typeof PROGRAM_PROVIDERS)[number], string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  grok: 'Grok Build',
  antigravity: 'Antigravity',
  opencode: 'OpenCode',
  dsh: 'DeepSeek Harness',
  hermes: 'Hermes Agent',
  pi: 'Pi',
  cursor: 'Cursor',
  codebuddy: 'CodeBuddy',
  minimax: 'MiniMax Code',
}

export const programName = (provider: LocalAgentProvider) =>
  provider === 'custom' ? provider : PROGRAM_NAMES[provider]

export type ProgramState = 'in-use' | 'ready' | 'signed-out' | 'installed'

export type ProgramRow = {
  provider: LocalAgentProvider
  version?: string
  state: ProgramState
  /** How its updates stand, when the app looked after them. */
  update?: EngineUpdateStatus
  /**
   * What "Use this" does: `adopt` lists this computer's own signed-in program as a runtime the
   * Bots can pick; `add` opens This computer, where it is added with a sign-in of its own.
   */
  use?: 'adopt' | 'add'
}

function programState(adopted: boolean, loggedIn: boolean | null | undefined): ProgramState {
  if (adopted) return 'in-use'
  if (loggedIn === true) return 'ready'

  return loggedIn === false ? 'signed-out' : 'installed'
}

const useOf = (provider: LocalAgentProvider, state: ProgramState) =>
  state === 'ready' && LINKED_LOGIN.has(provider) ? 'adopt' : 'add'

/**
 * Every AI program found on this computer: what the runtime reads now and what the engine
 * updates found, so neither the first look nor a slow shell leaves the list empty.
 */
export function programRows(
  local: LocalRuntimeState | null,
  engines: EngineUpdatesState,
): ProgramRow[] {
  return PROGRAM_PROVIDERS.flatMap((provider): ProgramRow[] => {
    const agent = local?.agents[provider]
    const cli = agent?.cli?.installed ? agent.cli : undefined
    const engine = engines.engines.find((entry) => entry.provider === provider)

    if (!cli && !engine) return []
    const version = cli?.version ?? engine?.version
    const state = programState(agent?.adopted === true, cli?.loggedIn)

    return [
      {
        provider,
        ...(version ? { version } : {}),
        state,
        ...(engine ? { update: engine.status } : {}),
        ...(state === 'in-use' ? {} : { use: useOf(provider, state) }),
      },
    ]
  })
}
