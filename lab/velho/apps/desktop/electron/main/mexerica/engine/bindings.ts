import { PROVIDER_KEY_PATTERN } from '../compatible-connection.ts'
import { compatibleBaseUrl } from '../compatible-provider-bridge.ts'

import { BackgroundSummaries } from './background-summary.ts'
import { bindingChatVeto, ChatModelIncompatible } from './chat-model.ts'
import { initialModels, readModelVisibility, visibleModels } from './model-visibility.ts'
import { classify } from './reply-decision.ts'
import type { QuickDecision } from './quick-decision.ts'
import { ToolExchange } from './tool-exchange.ts'

import type { CompatibleProtocol } from '../../../../src/mexerica/compatible-provider-types.ts'
import type { KeyStore } from '../compatible-connection.ts'
import type { CardBinding, EngineCards } from './card.ts'
import type { EngineManaged } from './managed.ts'
import type { NativeTranscript } from './native-transcript.ts'
import type { Identity } from './profile.ts'
import type { ResponsesHistory } from './responses-history.ts'
import type { ReturnPoints } from './return-point.ts'
import type { Turn } from './turn.ts'

export type Connection = {
  protocol: CompatibleProtocol
  model: string
  baseUrl: string
  models?: string[]
}
type Direct = Connection & { kind?: undefined; key: string }
type VaultBinding = { kind: 'vault'; model: string; managed: boolean }
export type Binding = Direct | CardBinding | { kind: 'managed'; model: string } | VaultBinding
export const isManaged = (binding: Binding) =>
  binding.kind === 'managed' || (binding.kind === 'vault' && binding.managed)

type Stored = Binding & { revision: string }

export function bindingSession() {
  const active = new Map<string, AbortController>()
  const summaries = new BackgroundSummaries()

  return {
    histories: new Map<string, unknown[] | ResponsesHistory>(),
    toolCalls: new Map<string, Set<string>>(),
    nativeTurns: new Map<string, NativeTranscript>(),
    exchanges: new ToolExchange(),
    tokens: 0,
    active,
    summaries,
    cancelActive() {
      summaries.clear()
      for (const controller of active.values()) controller.abort()
    },
  }
}

export function claimToolCall(
  toolCalls: Map<string, Set<string>>,
  historyId: string,
  callId: string,
) {
  const calls = toolCalls.get(historyId) ?? new Set<string>()

  if (calls.has(callId) || calls.size >= 4096) return false
  calls.add(callId)
  toolCalls.set(historyId, calls)

  return true
}

export type Sources = {
  quickDecision?: QuickDecision
  keys: KeyStore
  modelList?: () => boolean
  cards?: EngineCards
  managed?: EngineManaged
  returnPoints?: ReturnPoints
  vault?: (binding: VaultBinding, turn?: Turn) => Connection & { key: () => Promise<string | null> }
}

export const unavailable = () =>
  new Error('Connect a compatible provider to use the built-in engine.')

function validDirect(value: Partial<Direct>) {
  const { protocol, baseUrl, key, models } = value

  return (
    (models === undefined ||
      (Array.isArray(models) &&
        models.length <= 1000 &&
        models.includes(value.model ?? '') &&
        models.every(
          (model) => typeof model === 'string' && model.trim() && model.length <= 200,
        ))) &&
    typeof baseUrl === 'string' &&
    (protocol === 'openai-chat' || protocol === 'anthropic-messages') &&
    typeof key === 'string' &&
    PROVIDER_KEY_PATTERN.test(key) &&
    compatibleBaseUrl(baseUrl) === baseUrl
  )
}

function valid(value: unknown): value is Stored {
  if (!value || typeof value !== 'object') return false
  const stored = value as Partial<Stored>
  const { model, revision } = stored

  if (typeof revision !== 'string' || !revision || typeof model !== 'string' || !model.trim())
    return false
  switch (stored.kind) {
    case 'managed':
      return true
    case 'vault':
      return typeof stored.managed === 'boolean'
    case 'card':
      return typeof stored.sourceInstanceId === 'string' && typeof stored.ref === 'string'
    case undefined: {
      return validDirect(stored as Partial<Direct>)
    }
    default:
      return false
  }
}

export function encode(value: unknown) {
  if (!valid(value)) throw unavailable()

  return JSON.stringify(value)
}

export async function readBinding(keys: KeyStore, account: string) {
  try {
    const raw = await keys.get(account)
    const value: unknown = raw ? JSON.parse(raw) : null

    if (valid(value)) return value
  } catch {
    // A locked or unreadable credential store has no fallback.
  }
  throw unavailable()
}

export async function resolveBinding(
  sources: Sources,
  identity: Identity,
  stored: Binding,
  turn?: Turn,
  folder?: string,
) {
  if (turn && isManaged(stored) !== Boolean(turn.grant)) throw unavailable()
  const model = turn?.model ?? stored.model

  if (turn && bindingChatVeto(stored, sources, identity.owner)(model))
    throw new ChatModelIncompatible()
  if (
    model !== stored.model &&
    (!folder ||
      !sources.modelList?.() ||
      stored.kind === 'vault' ||
      !readModelVisibility(folder, initialModels(stored)).available.includes(model))
  )
    throw unavailable()
  const selected = { ...stored, model }

  switch (selected.kind) {
    case 'vault':
      if (!sources.vault) throw unavailable()

      return sources.vault(selected, turn)
    case 'managed': {
      const grant = turn?.grant

      if (!sources.managed) throw unavailable()
      const connection = await sources.managed.resolve(identity, model)

      return {
        ...connection,
        key: () => (grant ? connection.key(grant) : Promise.resolve(null)),
      }
    }
    case 'card':
      if (!sources.cards) throw unavailable()

      return {
        ...sources.cards.resolve(identity.owner, { ...selected, model: stored.model }),
        model,
      }
    case undefined:
      return { ...selected, key: () => Promise.resolve(selected.key) }
  }
}

export function runtimeBinding(
  {
    account,
    identity,
    check,
    binding,
    folder,
    session,
  }: {
    account: string
    identity: Identity
    check: () => void
    binding: Stored
    folder: string
    session: {
      histories: Map<string, unknown[] | ResponsesHistory>
      toolCalls: Map<string, Set<string>>
      nativeTurns: Map<string, NativeTranscript>
      summaries: BackgroundSummaries
    }
  },
  sources: Pick<Sources, 'quickDecision' | 'modelList' | 'cards' | 'vault' | 'returnPoints'>,
) {
  const { model, revision } = binding
  const historyId = (name: string) => JSON.stringify([revision, name])
  const { returnPoints } = sources
  const release = (name: string) => {
    const id = historyId(name)

    session.histories.delete(id)
    session.toolCalls.delete(id)
    session.nativeTurns.delete(name)
    session.summaries.cancel(name)
  }
  const chatVeto = () => bindingChatVeto(binding, sources, identity.owner)

  return {
    identity,
    check,
    model,
    revision,
    managed: isManaged(binding),
    classify: (input: Parameters<typeof classify>[4]) =>
      classify(binding, identity, sources, check, input),
    checkChatModel: (selected: string) => {
      check()
      if (chatVeto()(selected)) throw new ChatModelIncompatible()
    },
    readModels: () => {
      check()

      try {
        const veto = chatVeto()

        if (!sources.modelList?.() || binding.kind === 'vault')
          return { available: [model], visible: veto(model) ? [] : [model] }
        const initial = initialModels(binding)
        const state = readModelVisibility(folder, initial)

        return {
          available: state.available,
          visible: visibleModels(state).filter((id) => !veto(id)),
        }
      } catch {
        return { available: [model], visible: [] }
      }
    },
    alive: (name: string) =>
      session.histories.has(historyId(name)) || session.nativeTurns.has(name),
    cancelSummary: (name: string) => session.summaries.cancel(name, true),
    discard: (name: string) => {
      release(name)
      returnPoints?.discard({ folder, revision, conversation: name })
    },
    /** Brings back the context saved for this exact chat, if any. It starts no turn. */
    restore: (name: string, scope: string) => {
      release(name)
      const point = returnPoints?.read({ folder, account, revision, conversation: name, scope })

      if (!point) return
      session.histories.set(historyId(name), point.history)
      session.toolCalls.set(historyId(name), new Set(point.toolCalls))
    },
  }
}
