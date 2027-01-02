import { useMutation, useQuery } from '@tanstack/react-query'
import { useRef } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { NOW, queryClient } from '../../lib/query/client'
import { newOperation, request, taskKeys } from '../personal-tasks/client'
import { INBOX } from '../personal-tasks/contract'

import type { MeetingLink, TaskScope } from '../personal-tasks/contract'

const linksQuery = (scope: TaskScope, noteId: string) => ({
  ...NOW,
  queryKey: taskKeys.meetingLinks(scope, noteId),
  queryFn: async () => {
    const reply = await request(scope, { kind: 'meeting-links', noteId })

    if (!reply.ok || !Array.isArray(reply.value)) throw new Error('Meeting links unavailable')

    return reply.value as MeetingLink[]
  },
  retry: false,
  gcTime: 0,
})

// Old servers can create an ordinary task, but do not store links.
const legacyCreated = new Set<string>()

export function useMeetingTasks(scope: TaskScope, noteId: string, linked: boolean) {
  const options = linksQuery(scope, noteId)
  const links = useQuery({ ...options, enabled: linked }, queryClient)
  const busy = useRef(false)
  const legacyKey = (stepId: string) => JSON.stringify([...options.queryKey, stepId])
  const create = useMutation(
    {
      mutationFn: async ({
        stepId,
        prepare,
        replaceTaskId,
      }: {
        stepId: string
        prepare: () => Promise<{ title: string; notes: string } | undefined>
        replaceTaskId?: string
      }) => {
        const fields = await prepare()

        if (!fields) return
        const reply = await request(scope, {
          kind: 'apply',
          operation: newOperation({
            kind: 'item.create',
            id: crypto.randomUUID(),
            fields: { ...fields, listId: INBOX, priority: 'none', due: null },
            ...(linked ? { meetingStep: { noteId, stepId, replaceTaskId } } : {}),
          }),
        })

        if (linked) {
          // A reply can get lost after the server committed. Ask for the link before retrying.
          await queryClient.cancelQueries({ queryKey: options.queryKey })
          const fresh = await queryClient.query(options).catch(() => null)

          if (!fresh) {
            toast.error(t('Could not check meeting tasks'))

            return
          }
          if (fresh.some((link) => link.stepId === stepId && !link.deleted)) return
        } else if (reply.ok) {
          legacyCreated.add(legacyKey(stepId))

          return
        }
        if (!reply.ok)
          toast.error(t('Could not create the task'), t('Check your connection and try again.'))
      },
    },
    queryClient,
  )

  return {
    links,
    legacyDone: (stepId: string) => !linked && legacyCreated.has(legacyKey(stepId)),
    creating: create.isPending ? create.variables.stepId : undefined,
    create: async (input: Parameters<typeof create.mutateAsync>[0]) => {
      if (busy.current) return
      busy.current = true
      try {
        await create.mutateAsync(input)
      } finally {
        busy.current = false
      }
    },
  }
}
