import { useMutation, useQuery } from '@tanstack/react-query'
import { ChevronRight, Lightbulb } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { LoadFailed } from '../../views/settings/shared'
import { ModalFooter } from '../dialog/ModalLayout'

import { decideWikiSuggestion, listWikiSuggestions } from './client'
import { useWikiSuggestionsEnabled } from './useDriveEnabled'
import { WikiSuggestionForm } from './WikiSuggestionForm'

import type { WikiSuggestion } from './contract'

type Props = { teamId: string; userId: string }

export function WikiSuggestions(props: Props) {
  const supported = useWikiSuggestionsEnabled()
  const [open, setOpen] = useState(false)

  if (!supported) return null

  return (
    <div className="mt-2">
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Lightbulb aria-hidden className="size-4 text-action-primary" />
        {t('Wiki suggestions')}
      </Button>
      {open && <Suggestions {...props} onClose={() => setOpen(false)} />}
    </div>
  )
}

function Suggestions({ teamId, userId, onClose }: Props & { onClose: () => void }) {
  const queryKey = [...queryKeys.team(teamId), 'drive', userId, 'wiki-suggestions']
  const query = useQuery(
    {
      queryKey,
      queryFn: () => listWikiSuggestions(teamId),
      staleTime: 0,
      gcTime: 0,
      refetchInterval: 15_000,
      retry: false,
    },
    queryClient,
  )
  const [editing, setEditing] = useState<string | null>(null)
  const items = query.isError ? [] : (query.data ?? [])
  const selected = items.find((item) => item.id === editing && item.canReview)
  const saved = () => {
    setEditing(null)
    void queryClient.invalidateQueries({ queryKey })
    void queryClient.invalidateQueries({
      queryKey: [...queryKeys.team(teamId), 'drive', userId, 'list'],
    })
  }

  if (editing === 'new' || selected)
    return (
      <WikiSuggestionForm
        key={editing}
        teamId={teamId}
        existing={selected}
        onBack={() => setEditing(null)}
        onSaved={saved}
      />
    )

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Wiki suggestions')}
      width={540}
      footer={
        <ModalFooter>
          <Button onClick={() => setEditing('new')}>{t('Suggest guidance')}</Button>
        </ModalFooter>
      }
    >
      <div className="space-y-4 px-5 py-4 text-sm">
        <p className="text-secondary">
          {t('Only you and Wiki reviewers can see your suggestion before publication.')}
        </p>
        {query.isError ? (
          <LoadFailed
            message={t('Some items could not be loaded.')}
            onRetry={() => void query.refetch()}
          />
        ) : query.isPending ? (
          <p role="status">{t('Loading…')}</p>
        ) : items.length ? (
          <ul className="divide-y divide-line-control">
            {items.map((item) => (
              <SuggestionRow
                key={item.id}
                teamId={teamId}
                item={item}
                afterChange={saved}
                open={() => setEditing(item.id)}
              />
            ))}
          </ul>
        ) : (
          <p className="text-secondary">{t('No suggestions to review.')}</p>
        )}
      </div>
    </Modal>
  )
}

function SuggestionRow({
  teamId,
  item,
  open,
  afterChange,
}: {
  teamId: string
  item: WikiSuggestion
  open: () => void
  afterChange: () => void
}) {
  const withdraw = useMutation(
    {
      mutationFn: () => decideWikiSuggestion(teamId, item.id, { action: 'withdraw' }),
      onSuccess: afterChange,
      onError: (error) => {
        toast.apiError(t('Could not save'), error, {
          fallback: t('Check your connection and try again.'),
        })
      },
    },
    queryClient,
  )

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="break-words font-medium">{item.title}</p>
        <p className="break-words text-xs text-secondary">
          {t('Expires: {date}', { date: new Date(item.expiresAt).toLocaleDateString(locale) })}
          {item.mine && ` · ${t('Pending')}`}
        </p>
        {item.mine && (
          <p className="mt-2 whitespace-pre-wrap break-words text-secondary">{item.text}</p>
        )}
      </div>
      {item.canReview ? (
        <Button onClick={open} size="sm" variant="secondary">
          {t('Review')}
          <ChevronRight aria-hidden className="size-4 rtl:rotate-180" />
        </Button>
      ) : item.mine ? (
        <Button
          onClick={() => withdraw.mutate()}
          size="sm"
          variant="ghost"
          disabled={withdraw.isPending}
        >
          {t('Withdraw suggestion')}
        </Button>
      ) : null}
    </li>
  )
}
