import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { queryClient } from '../../lib/query/client'
import { driveCopyKeyEnabled, driveHosts } from '../drive/client'

import { driveMarkdown } from './carry.ts'
import { copyId, readCopy, useCopy, writeCopy } from './copyMemory.ts'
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
  const [chooseHost, setChooseHost] = useState(false)
  const [host, setHost] = useState('')
  const [busy, setBusy] = useState(false)
  const [drafted, setDrafted] = useState('')
  const onceFor = useRef('')
  const once = useRef('')
  const saving = useRef(false)
  const open = useRef(true)
  const title = furtherTitle(question)
  const content = driveMarkdown(question, excerpt, sources)
  const id = copyId(teamId, userId, title, content)
  const copy = useCopy(id)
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

  useEffect(() => {
    open.current = true

    return () => {
      open.current = false
    }
  }, [])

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
      stillOpen: () => open.current,
    })

    saving.current = false
    setBusy(false)
    if (result === 'added') {
      setDrafted(draftKey)
      onLeft?.()
    } else if (result === 'lost') onLost()
  }

  async function toDrive(another = false) {
    const before = another ? undefined : readCopy(id)

    if (saving.current || before?.saving) return
    const key = before?.key ?? crypto.randomUUID()

    writeCopy(id, { ...before, key, saving: true })
    saving.current = true
    setBusy(true)
    onClear()
    const outcome = await leaveForDrive(teamId, {
      scope: 'personal',
      title,
      content,
      folder: '',
      template: false,
      ...(copyKeys.data ? { copyKey: key } : {}),
      ...(chooseHost && host ? { host } : {}),
    })

    saving.current = false
    setBusy(false)
    if (outcome.kind === 'saved') return writeCopy(id, { key, savedId: outcome.id })
    writeCopy(id, {
      // A conflict answers the unanswered save: only another copy is left to offer.
      ...(outcome.kind === 'conflict' ? { conflict: true } : before),
      key,
      ...(outcome.kind === 'uncertain' ? { uncertain: true } : {}),
    })
    if (outcome.kind === 'host') {
      setChooseHost(true)
      setHost('')
    }
  }

  return {
    busy,
    // A save of this content left behind by an earlier preview.
    saving: Boolean(copy?.saving),
    drafted,
    toAgent,
    toDrive,
    uncertain: Boolean(copy?.uncertain),
    conflict: Boolean(copy?.conflict),
    chooseHost,
    host,
    setHost,
    hosts: hosts.data ?? [],
    hostsPending: hosts.isPending,
    hostsError: chooseHost && hosts.isError,
    retryHosts: () => void hosts.refetch(),
    copyKeysReady: copyKeys.isSuccess,
    canRetry: Boolean(copyKeys.data),
    copyKeysError: copyKeys.isError,
    retryCopyKeys: () => void copyKeys.refetch(),
    savedId: copy?.savedId,
  }
}
