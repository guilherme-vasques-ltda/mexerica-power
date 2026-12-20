import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'

import {
  createDeliverable,
  isDeliverableForbidden,
  isDeliverableFull,
  isDeliverableMissing,
} from './client'
import { DeliverableFields } from './DeliverableForm'
import { FormFooter } from './DeliverableParts'
import { createDraft, draftProblem, emptyDraft } from './draft'
import { refreshDeliverables } from './queries'

import type { Deliverable } from './contract'

export function CreateDeliverable({
  teamId,
  projectId,
  userId,
  onCancel,
  onCreated,
}: {
  teamId: string
  projectId: string
  userId: string
  onCancel: () => void
  onCreated: (item: Deliverable) => void
}) {
  const [draft, setDraft] = useState(emptyDraft)
  const create = useMutation(
    {
      mutationFn: () => createDeliverable(teamId, projectId, createDraft(draft)),
      onSuccess: async (item) => {
        await refreshDeliverables(teamId, userId, projectId)
        onCreated(item)
      },
      onError: (error: unknown) => {
        if (isDeliverableFull(error))
          toast.error(t('This project already has the maximum number of deliverables.'))
        else if (isDeliverableForbidden(error))
          toast.error(t('You cannot add deliverables to this project.'))
        else if (isDeliverableMissing(error))
          toast.error(t('You do not have access to this project.'))
        else toast.apiError(t('Could not create the deliverable'), error)
      },
    },
    queryClient,
  )
  const submit = () => {
    const problem = draftProblem(draft)

    if (problem) {
      toast.error(problem)

      return
    }
    create.mutate()
  }

  return (
    <>
      <header className="mb-5 space-y-1">
        <h1 className="text-[22px] font-semibold text-main">{t('New deliverable')}</h1>
        <p className="text-[13px] text-secondary">
          {t('Fill in the title and type; the text can come later.')}
        </p>
      </header>
      <DeliverableFields draft={draft} onChange={setDraft} disabled={create.isPending} />
      <FormFooter reason={draft.title.trim() ? null : t('Fill in the title to create')}>
        <Button size="sm" variant="ghost" disabled={create.isPending} onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button size="sm" disabled={create.isPending || !draft.title.trim()} onClick={submit}>
          {create.isPending ? t('Creating…') : t('Create deliverable')}
        </Button>
      </FormFooter>
    </>
  )
}
