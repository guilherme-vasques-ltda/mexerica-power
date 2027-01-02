import { autoCompactionPath, fetchAutoCompaction } from '../../shared/mexerica/auto-compaction.ts'
import { engineInstanceId } from '../../shared/mexerica/engine-instance.ts'
import { validSummaryLimits } from '../../shared/mexerica/openai-background-summary.ts'
import { stillCurrent } from '../account-request.ts'
import { getConversation } from '../agent/conversations.ts'
import { agentAccount } from '../agent/http.ts'
import { call } from '../atlas/client.ts'
import { requireMainProcessConsent } from '../consent.ts'
import { activeLocaleCode, t } from '../main/i18n.ts'
import { backgroundSummaryTarget, embeddedEngine } from '../main/local-runtime/index.ts'

import { engineWindow } from './app-window.ts'

import type { AutoCompactionPatch } from '../../shared/mexerica/auto-compaction.ts'
import type {
  SummaryLimits,
  SummaryTarget,
} from '../../shared/mexerica/openai-background-summary.ts'
import type { IpcMainInvokeEvent } from 'electron'

const id = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(value)

async function backgroundSummary(
  event: IpcMainInvokeEvent,
  input: SummaryTarget,
  limits?: SummaryLimits | null,
) {
  if (
    !engineWindow(event) ||
    !embeddedEngine ||
    !input ||
    !id(input.instanceId) ||
    !id(input.teamId) ||
    !id(input.chatId) ||
    typeof input.model !== 'string' ||
    input.model.length > 100
  )
    return null
  const { instanceId, teamId, chatId, model } = input
  const account = await agentAccount()
  const target = await backgroundSummaryTarget(instanceId, teamId, chatId, model)

  if (!target) return null
  const scope = {
    ...target,
    team: teamId,
    chat: chatId,
    model,
    check() {
      stillCurrent(account)
      target.check()
    },
  }
  const current = await embeddedEngine.backgroundSummary(instanceId, scope)

  if (limits === undefined || !current) return current
  const chat = await getConversation(chatId, teamId, { messages: 'omit', runtimeState: 'omit' })

  scope.check()
  if (chat.isOwner !== true || chat.readOnly || engineInstanceId(chat.runtimeId) !== instanceId)
    return null
  if (limits !== null) {
    if (!validSummaryLimits(limits, current.maxApplyAt)) return null
    const title = t('Allow background summaries?')
    const format = new Intl.NumberFormat(activeLocaleCode())
    const allowed = await requireMainProcessConsent(
      event.sender,
      {
        title,
        message: title,
        detail: t(
          'OpenAI may charge for a separate request with earlier messages. This chat prepares at {prepare} tokens and applies at {apply} tokens on this computer.',
          { prepare: format.format(limits.prepareAt), apply: format.format(limits.applyAt) },
        ),
        confirmLabel: t('Allow summaries'),
      },
      account.signal,
    )

    if (!allowed) return current
  }

  return embeddedEngine.backgroundSummary(instanceId, scope, limits)
}

export const autoCompactionChannels = {
  'mexerica:readAutoCompaction': (_event: unknown, teamId: string, model?: string) =>
    fetchAutoCompaction(
      teamId,
      (path) => call('GET', path, undefined, { timeoutMs: 5000 }),
      typeof model === 'string' && model.length <= 500 ? model : undefined,
    ),
  'mexerica:saveAutoCompaction': (_event: unknown, teamId: string, patch: AutoCompactionPatch) =>
    call('PATCH', autoCompactionPath(teamId), patch, { retry: false }),
  'mexerica:backgroundSummary': (event: IpcMainInvokeEvent, input: SummaryTarget) =>
    backgroundSummary(event, input).catch(() => null),
  'mexerica:saveBackgroundSummary': (
    event: IpcMainInvokeEvent,
    input: SummaryTarget,
    limits?: SummaryLimits | null,
  ) => (limits === undefined ? null : backgroundSummary(event, input, limits)),
}
