import { useRef, useState } from 'react'

import { parseAtlasError } from '../../../api/errors'
import { t } from '../../../i18n'
import { applyBotArea, changeBotArea, undoBotArea } from '../use-bot-voice-areas'

import type {
  Area,
  ReadReserveChange,
  Values,
  View,
} from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { AgentConversation } from '../../../api/agent-types'
import type { Receipt } from '../use-bot-voice-areas'

const defaults: Values = {
  readAloud: { enabled: true, choice: null },
  live: { enabled: true, choice: null },
  tools: { transcription: false, translation: false },
}

const readService = (value: Values[Area]) =>
  'choice' in value && value.enabled ? (value.choice?.provider ?? null) : null

export type AreaChangeProps<A extends Area> = {
  userId: string
  teamId: string
  area: A
  slots: { botId: string; ifRevision: string }[]
  bot?: AgentConversation
  view?: View<A>
  initialView?: View<A>
  reserveVersion?: 1
  listed: number
}

export function useBotAreaEdit<A extends Area>({
  userId,
  teamId,
  area,
  slots,
  bot,
  view,
  initialView,
  reserveVersion,
  listed,
}: AreaChangeProps<A>) {
  const initial = view?.value ?? initialView?.value ?? defaults[area]
  const [draft, setDraft] = useState<{ revision: string | undefined; value: Values[A] }>()
  const [working, setWorking] = useState(false)
  const [receipts, setReceipts] = useState<Receipt<A>[]>([])
  const [applied, setApplied] = useState<{
    total: number
    failed: number
    undo: boolean
    reserve?: boolean
  }>()
  const [error, setError] = useState('')
  const lock = useRef(false)
  const edited = draft && draft.revision === view?.revision ? draft.value : undefined
  const value = edited ?? initial
  const reservePrimaryPending = area === 'readAloud' && readService(value) !== readService(initial)
  const edit = (value: Values[A]) => {
    setDraft({ revision: view?.revision, value })
    setApplied(undefined)
    setError('')
  }
  const run = async (operation: () => Promise<void>) => {
    if (lock.current) return
    lock.current = true
    setWorking(true)
    setError('')
    setApplied(undefined)
    try {
      await operation()
    } catch (error) {
      const code = parseAtlasError(error).code

      setError(
        code === 'bot_voice_conflict'
          ? t('These settings changed. Review the current settings before saving again.')
          : code === 'voice_key_missing'
            ? t('Connect the service in Add connection before saving.')
            : code === 'voice_reserve_invalid' || code === 'voice_reserve_notice_required'
              ? t('Review the current settings and try again.')
              : t('Could not save the voice'),
      )
    } finally {
      lock.current = false
      setWorking(false)
    }
  }
  const apply = (write: Values[A] | null | undefined, reserve?: ReadReserveChange) =>
    run(async () => {
      if (reserve && reservePrimaryPending) return
      const reserveOnly = write === undefined && reserve !== undefined

      if (bot && view) {
        const saved = await changeBotArea(
          userId,
          teamId,
          area,
          bot.sessionId,
          reserveOnly
            ? { reserve, ifRevision: view.revision }
            : { value: write ?? null, ifRevision: view.revision },
          reserveVersion,
        )

        setReceipts([saved])
        setDraft((current) =>
          reserveOnly &&
          current?.revision === view.revision &&
          readService(saved.view.value) === readService(initial)
            ? { ...current, revision: saved.view.revision }
            : undefined,
        )
        setApplied({ total: 1, failed: 0, undo: false, reserve: reserveOnly })

        return
      }
      const results = await applyBotArea(
        userId,
        teamId,
        area,
        write,
        slots,
        reserveVersion,
        reserve,
      )
      const saved = results.filter((entry) => entry.ok)

      setReceipts(saved)
      setApplied({
        total: listed,
        failed: listed - saved.length,
        undo: false,
        reserve: reserveOnly,
      })
    })
  const undo = () =>
    run(async () => {
      const outcomes = await undoBotArea(
        userId,
        teamId,
        area,
        receipts,
        reserveVersion,
        ({ beforeReserve }) => {
          if (beforeReserve === undefined) return
          if (!beforeReserve?.active) return null

          return {
            primaryProvider: beforeReserve.primaryProvider,
            choice: beforeReserve.choice,
            acceptedNoticeVersion: 1,
          }
        },
      )
      const retry = outcomes.flatMap((outcome, index) =>
        outcome.status === 'rejected' &&
        parseAtlasError(outcome.reason).code !== 'bot_voice_conflict'
          ? [receipts[index]]
          : [],
      )

      setReceipts(retry)
      setApplied({
        total: outcomes.length,
        failed: outcomes.filter((outcome) => outcome.status === 'rejected').length,
        undo: true,
      })
    })

  return {
    edited,
    value,
    edit,
    working,
    receipts,
    applied,
    error,
    apply,
    undo,
    reservePrimaryPending,
  }
}
