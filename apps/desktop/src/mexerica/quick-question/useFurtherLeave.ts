import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { queryClient } from '../../lib/query/client'
import { driveCopyKeyEnabled, driveHosts } from '../drive/client'

import { driveMarkdown } from './carry.ts'
import { furtherTitle, leaveForAgent, leaveForDrive } from './furtherLeave.ts'

import type { QuickQuestionSource } from '../../../shared/mexerica/quick-question.ts'
import type { FurtherBot } from './furtherBots.ts'

/** Saving the excerpt to Drive or an Agent draft, including a same-key retry. */
export function useFurtherLeave({
  teamId,
  userId,
  question,
  excerpt,
  text,
  sources,
  bot,
  draftKey,
  onLeft,
  onLost,
  onClear,
}: {
  teamId: string
  userId: string
  question: string
  excerpt: string
  text: string
  sources: readonly QuickQuestionSource[]
  bot: FurtherBot | undefined
  draftKey: string
  onLeft?: () => void
  onLost: () => void
  onClear: () => void
}) {
  const [saved, setSaved] = useState<{ key: string; id: string }>()
  const [uncertain, setUncertain] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [chooseHost, setChooseHost] = useState(false)
  const [host, setHost] = useState('')
  const [busy, setBusy] = useState(false)
  const [drafted, setDrafted] = useState('')
  const [copyKey, setCopyKey] = useState(() => crypto.randomUUID())
  const onceFor = useRef('')
  const once = useRef('')
  const saving = useRef(false)
  const copyKeys = useQuery(
    {
      queryKey: ['user', userId, 'mexerica-drive-copy-key'],
      queryFn: driveCopyKeyEnabled,
      staleTime: 300_000,
      retry: false,
    },
    queryClient,
  )
  const hosts = useQuery(
    {
      queryKey: ['team', teamId, 'drive', 'hosts', 'quick-question'],
      queryFn: () => driveHosts(teamId),
      enabled: chooseHost,
      staleTime: 0,
      retry: false,
    },
    queryClient,
  )

  function rotate() {
    setCopyKey(crypto.randomUUID())
    setSaved(undefined)
    setUncertain(false)
    setConflict(false)
  }

  async function toAgent() {
    if (!bot || saving.current || drafted === draftKey) return
    saving.current = true
    setBusy(true)
    onClear()
    if (onceFor.current !== draftKey) {
      onceFor.current = draftKey
      once.current = crypto.randomUUID()
    }
    const result = await leaveForAgent({
      teamId,
      userId,
      botId: bot.sessionId,
      text,
      once: once.current,
    })

    saving.current = false
    setBusy(false)
    if (result === 'added') {
      setDrafted(draftKey)
      onLeft?.()
    } else if (result === 'lost') onLost()
  }

  async function toDrive(another = false) {
    if (saving.current) return
    const key = another ? crypto.randomUUID() : copyKey

    if (another) setCopyKey(key)
    saving.current = true
    setBusy(true)
    onClear()
    const outcome = await leaveForDrive(teamId, {
      scope: 'personal',
      title: furtherTitle(question),
      content: driveMarkdown(question, excerpt, sources),
      folder: '',
      template: false,
      ...(copyKeys.data ? { copyKey: key } : {}),
      ...(chooseHost && host ? { host } : {}),
    })

    saving.current = false
    setBusy(false)
    if (outcome.kind === 'saved') {
      setSaved({ key, id: outcome.id })
      setConflict(false)
      setUncertain(false)
    } else if (outcome.kind === 'uncertain') setUncertain(true)
    else if (outcome.kind === 'conflict') setConflict(true)
    else if (outcome.kind === 'host') {
      setChooseHost(true)
      setHost('')
    }
  }

  const sameCopy = saved?.key === copyKey

  return {
    busy,
    drafted,
    rotate,
    toAgent,
    toDrive,
    uncertain,
    conflict,
    chooseHost,
    host,
    setHost,
    hosts: hosts.data ?? [],
    hostsPending: hosts.isPending,
    copyKeysReady: copyKeys.isSuccess,
    canRetry: Boolean(copyKeys.data),
    copyKeysError: copyKeys.isError,
    savedId: sameCopy ? saved.id : undefined,
    sameCopy,
  }
}
