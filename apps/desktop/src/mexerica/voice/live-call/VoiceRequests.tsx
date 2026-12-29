import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { z } from 'zod'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { locale, t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { queryKeys } from '../../../lib/query/keys'
import { useVoiceCapabilities } from '../use-voice'

const receipts = z.object({
  requests: z.array(
    z.object({
      id: z.string(),
      callId: z.string(),
      preview: z.string(),
      at: z.iso.datetime(),
      state: z.enum(['pending', 'queued', 'received', 'failed', 'unconfirmed', 'result']),
      answer: z.string().optional(),
    }),
  ),
})
const label = {
  pending: () => t('Sending…'),
  queued: () => t('Queued'),
  received: () => t('Delivered'),
  failed: () => t('Message not sent'),
  unconfirmed: () => t('Delivery unconfirmed'),
  result: () => t('Response'),
}
const format = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' })

export function VoiceRequests({
  userId,
  teamId,
  sessionId,
}: {
  userId: string
  teamId?: string
  sessionId: string
}) {
  const offered = useVoiceCapabilities(userId, teamId)?.relay?.requests === true
  const [open, setOpen] = useState(false)
  const [clear, confirmClear] = useState(false)
  const [expanded, setExpanded] = useState<string>()
  const key = queryKeys.voiceRequests(teamId, userId, sessionId)
  const query = useQuery({
    queryKey: key,
    queryFn: async () =>
      receipts.parse(await window.api.mexericaVoiceRequests(sessionId, teamId)).requests,
    enabled: open && offered,
    refetchInterval: 5_000,
    gcTime: 0,
  })
  const remove = useMutation({
    mutationFn: () => window.api.mexericaVoiceRequests(sessionId, teamId, true),
    onSuccess: async () => {
      confirmClear(false)
      await queryClient.invalidateQueries({ queryKey: key })
    },
    onError: (error) => toast.apiError(t('Clear history'), error),
  })

  if (!offered) return null
  const calls = new Map<string, NonNullable<typeof query.data>>()

  for (const entry of query.data ?? []) {
    const group = calls.get(entry.callId)

    if (group) group.push(entry)
    else calls.set(entry.callId, [entry])
  }
  const close = () => {
    setOpen(false)
    confirmClear(false)
    setExpanded(undefined)
  }

  return (
    <>
      <Button size="xs" variant="ghost" onClick={() => setOpen(true)}>
        {t('Requests from the call')}
      </Button>
      {open && (
        <Modal
          open
          onClose={close}
          title={t('Requests from the call')}
          footer={
            query.data?.length ? (
              <div className="flex justify-end gap-2">
                {clear && (
                  <Button variant="ghost" onClick={() => confirmClear(false)}>
                    {t('Cancel')}
                  </Button>
                )}
                <Button
                  variant={clear ? 'destructive' : 'ghost'}
                  disabled={remove.isPending}
                  onClick={() => (clear ? remove.mutate() : confirmClear(true))}
                >
                  {clear ? t('Delete') : t('Clear history')}
                </Button>
              </div>
            ) : undefined
          }
        >
          <div className="space-y-4 p-4 text-sm">
            {query.isFetching || query.isPending ? (
              <p role="status">{t('Loading…')}</p>
            ) : query.isError ? (
              <p role="status">
                {t('Not available')}{' '}
                <Button size="xs" variant="ghost" onClick={() => void query.refetch()}>
                  {t('Try again')}
                </Button>
              </p>
            ) : !query.data.length ? (
              <p>{t('Nothing here yet')}</p>
            ) : (
              [...calls].map(([callId, entries]) => (
                <section key={callId} className="space-y-2">
                  <h3 className="text-xs text-tertiary">
                    {format.format(new Date(entries.at(-1)!.at))}
                  </h3>
                  {entries.map((entry) => (
                    <div key={entry.id} className="rounded-lg bg-surface-muted px-3 py-2">
                      <div className="break-words">{entry.preview}</div>
                      <div className="flex items-center justify-between text-xs text-secondary">
                        <span>
                          {label[entry.state]()} · {format.format(new Date(entry.at))}
                        </span>
                        {entry.answer && (
                          <Button
                            size="xs"
                            variant="ghost"
                            aria-expanded={expanded === entry.id}
                            onClick={() =>
                              setExpanded(expanded === entry.id ? undefined : entry.id)
                            }
                          >
                            {expanded === entry.id ? t('Close') : t('View result')}
                          </Button>
                        )}
                      </div>
                      {expanded === entry.id && (
                        <p className="mt-2 whitespace-pre-wrap break-words">{entry.answer}</p>
                      )}
                    </div>
                  ))}
                </section>
              ))
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
