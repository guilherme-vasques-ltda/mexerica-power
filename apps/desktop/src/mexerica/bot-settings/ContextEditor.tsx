import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { BERGA_NAME } from '../berga/name'

import type { InstructionContext } from '../../types/instructions'

export function ContextEditor({
  item,
  teamId,
  reload,
}: {
  item: InstructionContext
  teamId: string
  reload: () => Promise<unknown>
}) {
  // Keep the original text alongside the draft so a background refresh cannot undo another edit.
  const [draft, setDraft] = useState<{ text: string; previous: string } | null>(null)
  const save = useMutation(
    {
      mutationFn: (change: NonNullable<typeof draft>) =>
        api.atlasSaveInstructionContext(teamId, {
          sessionId: item.sessionId,
          scope: item.scope,
          ...change,
        }),
      onSuccess: async () => {
        await reload()
        setDraft(null)
        toast.success(t('Saved'))
      },
      onError: (err) => {
        void reload()
        toast.apiError(t('Couldn’t save the instruction'), err)
      },
    },
    queryClient,
  )
  const group = item.scope === 'group'
  const name = group ? item.title || t('Group chats') : BERGA_NAME

  return (
    <div className="w-full min-w-0 rounded-[10px] bg-surface-sunken px-3 py-2">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          {group && <h3 className="truncate text-[13px] font-medium text-main">{name}</h3>}
          {!draft && item.text && (
            <p
              dir="auto"
              className="line-clamp-2 whitespace-pre-wrap break-words text-[13px] text-secondary"
            >
              {item.text}
            </p>
          )}
        </div>
        {!draft && (
          <Button
            size="sm"
            variant="secondary"
            aria-label={`${t('Edit')} · ${name}`}
            onClick={() => setDraft({ text: item.text, previous: item.text })}
          >
            {t('Edit')}
          </Button>
        )}
      </div>
      {draft && (
        <div className="mt-2">
          <textarea
            aria-label={name}
            dir="auto"
            maxLength={8000}
            rows={5}
            disabled={save.isPending}
            value={draft.text}
            className="w-full resize-y rounded-[10px] border border-line-control bg-surface-sheet p-3 text-[13px] text-main focus:border-line-focus focus:outline-none"
            onChange={(event) => setDraft({ ...draft, text: event.target.value })}
          />
          <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
            <span className="me-auto text-xs tabular-nums text-tertiary">
              {draft.text.length} / 8000
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={save.isPending}
              onClick={() => setDraft(null)}
            >
              {t('Cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={save.isPending || draft.text.trim() === draft.previous}
              onClick={() => save.mutate(draft)}
            >
              {t('Save changes')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
