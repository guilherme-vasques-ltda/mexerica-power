import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { updateMeetingAgenda } from './client-brief'
import { bergaKeys } from './queries'

import type { BriefScope } from './brief-model'
import type { MeetingAgendaChange, MeetingAgendaDraft, MeetingAgendaOffer } from './brief-types'

export function useMeetingAgenda({ teamId, userId }: BriefScope) {
  const scope = JSON.stringify([teamId, userId])
  const [editor, setEditor] = useState<{ scope: string; draft: MeetingAgendaDraft }>()
  const mutation = useMutation(
    {
      mutationFn: (change: MeetingAgendaChange) => updateMeetingAgenda(teamId, change),
      onSuccess: (draft, change) => {
        setEditor(change.intent !== 'save' || draft.conflict ? { scope, draft } : undefined)
      },
      onError: (error, change) =>
        toast.apiError(
          change.intent === 'save' ? t('Could not save') : t('Could not load your notices.'),
          error,
          { fallback: t('Check your connection and try again.') },
        ),
      onSettled: () =>
        void queryClient.invalidateQueries({ queryKey: bergaKeys.brief(teamId, userId) }),
    },
    queryClient,
  )

  return {
    draft: editor?.scope === scope ? editor.draft : undefined,
    pending: mutation.isPending,
    open: ({ id, ready }: MeetingAgendaOffer) =>
      mutation.mutate({ id, intent: ready ? 'open' : 'prepare' }),
    save: (id: string, revision: number, body: string) =>
      mutation.mutate({ id, intent: 'save', revision, body }),
    close: () => setEditor(undefined),
  }
}

export type AgendaEditor = ReturnType<typeof useMeetingAgenda>
