import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { useTeamMembers } from '../../../lib/bindingAccess'
import { queryClient } from '../../../lib/query/client'
import { LoadFailed } from '../../../views/settings/shared'
import { useProjectPageHome } from '../../projects/page-home'
import { ProjectPageFrame } from '../../projects/PageFrame'
import { openProjectPage } from '../../projects/project-page'
import { useServerProject } from '../../projects/queries'

import {
  isDeliverableConflict,
  isDeliverableForbidden,
  isDeliverableMissing,
  removeDeliverable,
  updateDeliverable,
} from './client'
import { DeliverableText } from './DeliverableComments'
import { DeliverableHeader } from './DeliverableHeader'
import {
  DeliverableConflict,
  DeliverableEditor,
  DeliverableMissing,
  DeliverableSkeleton,
  UnsavedConfirm,
} from './DeliverableParts'
import { DeliverableSummaryAction } from './DeliverySummary'
import { changesFromDraft, draftFrom, draftProblem, isDraftDirty } from './draft'
import { authorName, updatedLabel } from './labels'
import { openDeliverablesPage } from './navigation'
import {
  deliverableKeys,
  deliverableQuery,
  refreshDeliverables,
  useDeliverableCommentsEnabled,
  useDeliverablesEnabled,
} from './queries'

import type { Deliverable, DeliverableChanges, DeliverableStatus } from './contract'
import type { DeliverableFormDraft } from './draft'

/** One deliverable: reads in place, edits in place, changes status, opens its conversation. */
export function DeliverablePage({
  teamId,
  projectId,
  deliverableId,
  onOpenConversation,
}: {
  teamId: string
  projectId: string
  deliverableId: string
  onOpenConversation: (sessionId: string) => void
}) {
  const enabled = useDeliverablesEnabled(teamId)
  const commentsEnabled = useDeliverableCommentsEnabled(teamId)
  const userId = useCurrentUser()?.id ?? ''
  const { area, onClose } = useProjectPageHome(teamId)
  const { project } = useServerProject(teamId, projectId)
  const members = useTeamMembers(teamId)
  const query = useQuery(
    {
      ...deliverableQuery(teamId, userId, projectId, deliverableId),
      enabled: enabled && Boolean(userId),
    },
    queryClient,
  )
  const item = query.data
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<DeliverableFormDraft | null>(null)
  const [conflict, setConflict] = useState(false)
  const [confirm, setConfirm] = useState<'leave' | 'cancel' | null>(null)
  const [pendingGo, setPendingGo] = useState<(() => void) | null>(null)

  const handleError = (error: unknown, title: string) => {
    if (isDeliverableConflict(error)) {
      setConflict(true)

      return
    }
    if (isDeliverableForbidden(error)) {
      toast.error(t('You cannot change this deliverable.'))

      return
    }
    if (isDeliverableMissing(error)) {
      toast.error(t('This deliverable is no longer available.'))

      return
    }
    toast.apiError(title, error)
  }

  const keep = (saved: Deliverable) => {
    queryClient.setQueryData(deliverableKeys.one(teamId, userId, projectId, deliverableId), saved)
    void refreshDeliverables(teamId, userId, projectId)
  }

  const saveEdit = useMutation(
    {
      mutationFn: (input: { current: Deliverable; changes: DeliverableChanges }) =>
        updateDeliverable(
          teamId,
          projectId,
          input.current.id,
          input.current.revision,
          input.changes,
        ),
      onSuccess: (saved) => {
        keep(saved)
        setEditing(false)
        setDraft(null)
        setConflict(false)
      },
      onError: (error: unknown) => handleError(error, t('Could not save the deliverable')),
    },
    queryClient,
  )
  const changeStatus = useMutation(
    {
      mutationFn: (input: { current: Deliverable; status: DeliverableStatus }) =>
        updateDeliverable(teamId, projectId, input.current.id, input.current.revision, {
          status: input.status,
        }),
      onSuccess: (saved) => {
        keep(saved)
        setConflict(false)
      },
      onError: (error: unknown) => handleError(error, t('Could not change the status')),
    },
    queryClient,
  )
  const remove = useMutation(
    {
      mutationFn: (current: Deliverable) =>
        removeDeliverable(teamId, projectId, current.id, current.revision),
      onSuccess: async () => {
        queryClient.removeQueries({
          queryKey: deliverableKeys.one(teamId, userId, projectId, deliverableId),
        })
        await refreshDeliverables(teamId, userId, projectId)
        openDeliverablesPage(teamId, projectId)
      },
      onError: (error: unknown) => handleError(error, t('Could not delete the deliverable')),
    },
    queryClient,
  )
  const busy = saveEdit.isPending || changeStatus.isPending || remove.isPending
  const dirty = Boolean(editing && draft && item && isDraftDirty(draft, item))

  const leave = (go: () => void) => {
    if (dirty) {
      setConfirm('leave')
      setPendingGo(() => go)

      return
    }
    go()
  }
  const goHome = () => leave(onClose)
  const goDeliverables = () => leave(() => openDeliverablesPage(teamId, projectId))
  const goProject = () => leave(() => openProjectPage(teamId, projectId))
  const baseTrail = [
    ...(project ? [{ label: project.name, go: goProject }] : []),
    { label: t('Deliverables'), go: goDeliverables },
  ]
  const trail = [...baseTrail, { label: item?.title ?? t('Deliverable') }]
  const denied = isDeliverableMissing(query.error)

  if (!enabled)
    return (
      <ProjectPageFrame area={area} onClose={goHome} trail={trail}>
        <p className="text-[13px] text-secondary">
          {t('Deliverables are not available on this server yet.')}
        </p>
      </ProjectPageFrame>
    )

  if (query.isLoading || (!query.isError && !item))
    return (
      <ProjectPageFrame area={area} onClose={goHome} trail={trail}>
        <DeliverableSkeleton />
      </ProjectPageFrame>
    )
  if (query.isError || !item)
    return (
      <ProjectPageFrame area={area} onClose={goHome} trail={trail}>
        {denied ? (
          <DeliverableMissing onBack={() => openDeliverablesPage(teamId, projectId)} />
        ) : (
          <LoadFailed
            message={t('Could not load this deliverable.')}
            onRetry={() => void query.refetch()}
          />
        )}
      </ProjectPageFrame>
    )

  const author = authorName(item.source, userId, members)
  const when = updatedLabel(item.updatedAt)
  const startEdit = () => {
    setDraft(draftFrom(item))
    setEditing(true)
    setConflict(false)
  }
  const cancelEdit = () => {
    if (dirty) {
      setConfirm('cancel')
      setPendingGo(null)

      return
    }
    setEditing(false)
    setDraft(null)
    setConflict(false)
  }
  const save = () => {
    if (!draft) return
    const problem = draftProblem(draft)

    if (problem) {
      toast.error(problem)

      return
    }
    saveEdit.mutate({ current: item, changes: changesFromDraft(draft) })
  }
  const reload = async () => {
    const fresh = await query.refetch()

    if (fresh.data) {
      if (editing) setDraft(draftFrom(fresh.data))
      setConflict(false)
    }
  }

  return (
    <ProjectPageFrame area={area} onClose={goHome} trail={trail} wide={commentsEnabled && !editing}>
      {conflict && (
        <DeliverableConflict
          busy={busy}
          myText={editing && draft ? draft.content : null}
          onReload={() => void reload()}
        />
      )}
      {confirm && (
        <UnsavedConfirm
          kind={confirm}
          onKeepEditing={() => {
            setConfirm(null)
            setPendingGo(null)
          }}
          onDiscard={() => {
            const go = pendingGo
            const kind = confirm

            setConfirm(null)
            setPendingGo(null)
            setEditing(false)
            setDraft(null)
            setConflict(false)
            if (kind === 'leave') go?.()
          }}
        />
      )}
      {editing && draft ? (
        <>
          <h1 className="mb-5 text-[22px] font-semibold text-main">{t('Edit deliverable')}</h1>
          <DeliverableEditor
            draft={draft}
            onChange={setDraft}
            busy={busy}
            conflict={conflict}
            onCancel={cancelEdit}
            onSave={save}
          />
        </>
      ) : (
        <>
          <DeliverableHeader
            item={item}
            author={author}
            when={when}
            busy={busy}
            onChangeStatus={(status) => changeStatus.mutate({ current: item, status })}
            onEdit={startEdit}
            onRemove={() => remove.mutate(item)}
            onOpenConversation={onOpenConversation}
            summaryAction={<DeliverableSummaryAction teamId={teamId} item={item} size="sm" />}
          />
          <DeliverableText teamId={teamId} item={item} comments={commentsEnabled} />
        </>
      )}
    </ProjectPageFrame>
  )
}
