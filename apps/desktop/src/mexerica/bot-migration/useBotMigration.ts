// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import { initialChoices, selection, serverSelection } from './selection'
import { migrationText } from './texts'
import { useMigrationModels } from './useMigrationModels'

import type { Choices } from './selection'
import type { MigrationPreview } from '../../../shared/mexerica/bot-migration'
import type { BotImportPreview, BotImportTarget } from '../../api/bot-import-types'

type Local = {
  preview: MigrationPreview
  choices: Choices
  newCopy: boolean
  target?: BotImportTarget
}
type Server = { preview: BotImportPreview; results: boolean }
type Action = 'save' | 'choose' | 'send' | 'apply' | 'refresh'

const importStatus = (target: BotImportTarget, id: string) =>
  queryOptions({
    queryKey: [...queryKeys.team(target.teamId), 'bot-import', id],
    queryFn: () => api.agentGetBotImportStatus(target, id),
    gcTime: 0,
    staleTime: 0,
    networkMode: 'always',
  })

function discard(id: string) {
  void api.agentDiscardBotMigration(id).catch((cause: unknown) =>
    toast.apiError(t('Preview cleanup'), cause, {
      fallback: t('Check your connection and try again.'),
    }),
  )
}

export function useBotMigration(teamId: string) {
  const client = useQueryClient()
  const [local, setLocal] = useState<Local>()
  const [server, setServer] = useState<Server>()
  const [action, setAction] = useState<Action>()
  const [readFailed, setReadFailed] = useState(false)
  const busy = useRef(false)
  const live = useRef(true)
  const session = useRef<string | undefined>(undefined)
  const models = useMigrationModels(teamId, local?.preview, server?.preview, server?.results)
  const checked = local && selection(local.preview.manifest, local.choices)
  const review = server && serverSelection(server.preview)
  const canSend =
    checked && checked.pick.bots.length > 0 && !checked.needsMembers && !checked.needsFiles
  const stage = useMutation({
    mutationFn: async () => {
      if (!local || !canSend) return

      return api.agentStageBotMigration(
        local.target ?? { teamId },
        local.preview.id,
        checked.pick,
        local.newCopy,
      )
    },
    gcTime: 0,
  })
  const create = useMutation({
    mutationFn: async (target: BotImportTarget) => {
      if (!server || !review || review.blocked || review.complete || server.preview.running) return

      return api.agentApplyBotImport(target, server.preview.id, {
        ...review.apply,
        ...models.picks,
      })
    },
    gcTime: 0,
  })

  useEffect(() => {
    live.current = true

    return () => {
      live.current = false
      if (session.current) discard(session.current)
    }
  }, [])

  async function run(name: Action, task: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    setAction(name)
    try {
      await task()
    } catch (cause) {
      if (!live.current) return
      if (name === 'choose') setReadFailed(true)
      toast.apiError(t('Import could not finish. Try again.'), cause, {
        fallback: t('Check your connection and try again.'),
      })
    } finally {
      busy.current = false
      if (live.current) setAction(undefined)
    }
  }

  async function choose() {
    const preview = await api.agentInspectBotMigration(teamId)

    if (!preview) return
    if ('error' in preview) {
      if (live.current) {
        if (session.current) discard(session.current)
        session.current = undefined
        setLocal(undefined)
        setReadFailed(true)
        toast.error(migrationText[preview.error]())
      }

      return
    }
    if (!live.current) return discard(preview.id)
    if (session.current && session.current !== preview.id) discard(session.current)
    session.current = preview.id
    models.reset()
    stage.reset()
    create.reset()
    setReadFailed(false)
    setLocal({ preview, choices: initialChoices(preview.manifest), newCopy: false })
    setServer(undefined)
  }

  function show(preview: BotImportPreview, applied = false) {
    const results = Boolean(
      applied ||
      preview.running ||
      preview.selection ||
      preview.items.some((item) => item.state !== 'pending'),
    )

    if (live.current && !preview.running && preview.items.some((item) => item.state === 'failed'))
      toast.error(t('Import could not finish. Try again.'), t('Retry incomplete items'))
    if (results) void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
    if (live.current) setServer({ preview, results })
  }

  async function send() {
    if (!local || !canSend || server) return
    const preview = await stage.mutateAsync()

    if (!preview || !live.current) return
    setLocal({ ...local, target: { ...preview.target, teamId } })
    show(preview)
  }

  async function apply() {
    if (!local?.target) return
    const preview = await create.mutateAsync(local.target)

    if (preview) show(preview, true)
  }

  async function refresh() {
    if (!local?.target || !server) return
    show(await client.fetchQuery(importStatus(local.target, server.preview.id)))
    create.reset()
  }

  function edit(newCopy: boolean) {
    if (!local || busy.current) return
    setServer(undefined)
    models.reset()
    setLocal({ ...local, newCopy })
    stage.reset()
    create.reset()
  }

  return {
    local,
    checked,
    canSend,
    server,
    review,
    modelForBot: models.forBot,
    uncertain: create.isError,
    action,
    busy: Boolean(action),
    readFailed,
    save: () => void run('save', () => api.agentSaveGrokExportSkill()),
    choose: () => void run('choose', choose),
    send: () => void run('send', send),
    apply: () => void run('apply', apply),
    refresh: () => void run('refresh', refresh),
    change: (choices: Choices) => {
      if (local && !busy.current) setLocal({ ...local, choices })
    },
    edit,
  }
}
