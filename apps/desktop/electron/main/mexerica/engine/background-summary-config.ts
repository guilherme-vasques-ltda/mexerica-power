import { validSummaryLimits } from '../../../../shared/mexerica/openai-background-summary.ts'

import {
  readSummarySettings,
  saveSummarySettings,
  summaryScope,
} from './background-summary-settings.ts'
import { unavailable } from './bindings.ts'

import type { SummaryLimits } from '../../../../shared/mexerica/openai-background-summary.ts'
import type { ProviderProtocol } from '../compatible-provider-bridge.ts'
import type { BackgroundSummaries } from './background-summary.ts'
import type { Turn } from './turn-wire.ts'

type SummarySession = {
  team: string
  chat: string
  model: string
  conversation: string
  sessionEpoch: string
  bindingRevision: string
  check: () => void
}

type Profile = {
  binding: { kind?: string; revision: string }
  folder: string
  session: { summaries: BackgroundSummaries }
  connection: { protocol: ProviderProtocol; model: string }
  check: () => void
}

function configure(
  { binding, folder, session, connection, check }: Profile,
  target: SummarySession,
  limits?: SummaryLimits | null,
) {
  if (
    connection.protocol !== 'openai-responses' ||
    (binding.kind !== undefined && binding.kind !== 'card') ||
    connection.model !== target.model
  )
    return null
  check()
  target.check()
  const scope = { ...target, revision: binding.revision }
  const key = JSON.stringify([summaryScope(scope), target.sessionEpoch])
  const saved = readSummarySettings(folder, scope)
  const current = session.summaries.offer(target.conversation, key, saved)

  if (limits === undefined || !current) return current
  if (limits !== null && !validSummaryLimits(limits, current.maxApplyAt)) throw unavailable()
  saveSummarySettings(folder, scope, limits)
  session.summaries.cancel(target.conversation, true)

  return session.summaries.offer(target.conversation, key, limits)
}

export const backgroundSummaryControl =
  (ready: (id: string, turn: Turn) => Promise<Profile>) =>
  async (id: string, target: SummarySession, limits?: SummaryLimits | null) =>
    configure(
      await ready(id, {
        ...target,
        revision: target.bindingRevision,
        prompt: '',
        text: () => {},
      }),
      target,
      limits,
    )
