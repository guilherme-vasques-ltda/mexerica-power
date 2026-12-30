// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation } from '@tanstack/react-query'
import { createElement, useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { runSkillArchive } from './reconcile'

import type { SkillArchiveTarget } from '../../../shared/mexerica/skill-archive'
import type { SkillScope, TeamSkillSummary } from '../../api'
import type { LoadState } from '../../views/skills/skillsShared'

type Args = {
  teamId: string
  scope: SkillScope
  canEdit: boolean
  state: LoadState
  activeRows: TeamSkillSummary[]
  filter: string
  reload: () => Promise<unknown>
}

type Confirmation = { archived: boolean; targets: SkillArchiveTarget[] }

export function useSkillArchive({
  teamId,
  scope,
  canEdit,
  state,
  activeRows,
  filter,
  reload,
}: Args) {
  const [showArchived, setShowArchived] = useState(false)
  const [checked, setChecked] = useState(new Set<string>())
  const [unconfirmed, setUnconfirmed] = useState(new Set<string>())
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const running = useRef(false)
  const active = useRef(false)
  const stored = state.kind === 'ready' ? state.manifest.archivedSkills : undefined
  const offered = stored !== undefined
  const archived = offered && showArchived
  const manage = offered && canEdit
  const search = filter.trim().toLowerCase()
  const rows = archived
    ? stored.filter(
        (row) =>
          row.name.toLowerCase().includes(search) ||
          row.description?.toLowerCase().includes(search),
      )
    : activeRows
  const selected = new Set(
    rows.flatMap((row) => (checked.has(row.name) && !unconfirmed.has(row.name) ? [row.name] : [])),
  )

  useEffect(() => {
    active.current = true

    return () => {
      active.current = false
    }
  }, [])
  const mutation = useMutation({
    mutationFn: async ({ archived, targets }: Confirmation) => {
      const result = await runSkillArchive(
        archived,
        targets,
        (input) => window.api.teamSkillsChangeArchive(teamId, scope, input),
        (input) => window.api.teamSkillsArchiveStatus(teamId, scope, input),
        () => active.current,
      )

      if (!active.current) return
      setChecked(result.refused)
      setUnconfirmed((previous) => new Set([...previous, ...result.unconfirmed]))
      await reload()
      if (!active.current) return
      if (result.applied.size)
        toast.success(
          archived ? t('Archived Skills') : t('Skills restored'),
          String(result.applied.size),
        )
      if (result.refused.size)
        toast.error(
          t('Skills not changed'),
          createElement('span', null, [...result.refused].join(', ')),
        )
      if (result.unconfirmed.size)
        toast.error(
          t('Skill changes unconfirmed'),
          createElement('span', null, [...result.unconfirmed].join(', ')),
        )
    },
    onSettled: () => {
      running.current = false
    },
    retry: false,
  })

  return {
    archived,
    offered,
    manage,
    rows,
    selected,
    setSelected: setChecked,
    confirmation,
    busy: mutation.isPending,
    toggle: () => {
      setShowArchived(!archived)
      setChecked(new Set())
      setConfirmation(null)
    },
    open: (items: TeamSkillSummary[]) => {
      if (!manage || running.current) return
      const targets = items.flatMap((item) =>
        item.archiveVersion && !unconfirmed.has(item.name)
          ? [{ name: item.name, version: item.archiveVersion }]
          : [],
      )

      if (targets.length) setConfirmation({ archived: !archived, targets })
    },
    close: () => setConfirmation(null),
    confirm: () => {
      if (!manage || !confirmation || running.current) return
      running.current = true
      setConfirmation(null)
      mutation.mutate(confirmation)
    },
  }
}
