import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { api } from '../../api'
import { ipcErrorMessage } from '../../components/channels/botTemplates'
import { loadChannelAhead } from '../../components/channels/useChannel'
import { queryKeys } from '../../lib/query/keys'

import { packageText } from './texts'
import { refreshPackages } from './use-bot-packages'

import type { BotImportStart } from '../../api/bot-import-types'
import type { BotPackageCard } from './contract'

type Attempt = { copyId: string; target: BotImportStart; staged: boolean }

/** Installs through the Bot import. A retry repeats the same attempt, so it never makes a second Bot. */
async function install(teamId: string, card: BotPackageCard, attempt: Attempt) {
  const preview = await api.agentChooseBotImport(attempt.target, attempt.copyId, card)

  if (!preview) throw new Error(packageText.addFailed())
  attempt.staged = true
  const target = { teamId, ...preview.target }

  attempt.target = target
  const done = preview.running || preview.items.some((item) => item.state === 'applied')
  const next = done
    ? preview
    : await api.agentApplyBotImport(target, preview.id, {
        botKeys: preview.manifest.bots.map((bot) => bot.key),
        chatKeys: [],
        enableSchedules: false,
        scheduleActivationConfirmed: false,
      })
  const bot = next.items.find((item) => item.kind === 'bot' && item.state === 'applied')

  if (!bot) throw new Error(next.items.find((item) => item.error)?.error ?? packageText.notReady())

  return bot
}

export function useAddPackage(
  teamId: string,
  card: BotPackageCard,
  onAdded: (chatId: string) => void,
) {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const attempt = useRef<Attempt | null>(null)
  const running = useRef(false)

  async function add() {
    if (running.current) return
    attempt.current ??= { copyId: crypto.randomUUID(), target: { teamId }, staged: false }
    running.current = true
    setBusy(true)
    setError('')
    try {
      const bot = await install(teamId, card, attempt.current)
      const chatId = bot.privateChatId ?? bot.sessionId

      // Its face is a detail: a failure keeps the default one on a Bot that already exists.
      await api.agentSetSuggestedBotFace(bot.sessionId, card.role, teamId).catch(() => undefined)
      void refreshPackages(teamId)
      await Promise.all([
        client.refetchQueries({ queryKey: queryKeys.agentSessions(teamId) }),
        loadChannelAhead(client, teamId, chatId),
      ])
      onAdded(chatId)
    } catch (cause) {
      setError(ipcErrorMessage(cause, packageText.addFailed()))
      if (!attempt.current.staged) attempt.current = null
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return { add, busy, error }
}
