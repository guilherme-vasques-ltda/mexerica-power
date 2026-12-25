import { ChevronDown, Copy, Undo2 } from 'lucide-react'
import { useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'

import type { AgentConversation } from '../../api/agent-types'

type Props = {
  teamId: string
  bot: string
  rows: readonly AgentConversation[]
  draft: string
  unsaved: boolean
  onCopy: (text: string) => void
}

/** A snapshot of the selected Bot's saved text. Only the destination's draft changes. */
export function CopyInstructions({ teamId, bot, rows, draft, unsaved, onCopy }: Props) {
  const [open, setOpen] = useState(false)
  const [selected, select] = useState('')
  const [query, search] = useState('')
  const [undo, setUndo] = useState<{ before: string; after: string }>()

  function apply(text: string) {
    setUndo({ before: draft, after: text })
    onCopy(text)
    setOpen(false)
    select('')
    search('')
  }

  const sources = open
    ? rows.filter(
        (row) =>
          row.isOwner === true &&
          (!row.teamId || row.teamId === teamId) &&
          row.sessionId !== bot &&
          isBotRow(row) &&
          !row.berga &&
          !row.group &&
          !row.archivedAt &&
          !row.readOnly &&
          !row.credentialSource &&
          !row.triggerRun &&
          row.instructions?.trim(),
      )
    : []
  const visible = sources.filter((row) =>
    (row.title || t('Bot|deviceApps'))
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  )
  const text = visible.find((row) => row.sessionId === selected)?.instructions
  const combined = draft.trimEnd() + '\n\n' + (text ?? '')
  const full = Boolean(draft.trim()) && combined.trim().length > 8000

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Copy aria-hidden className="size-3.5" />
          {t('Copy from another Bot')}
          <ChevronDown aria-hidden className={open ? 'size-3.5 rotate-180' : 'size-3.5'} />
        </Button>
        {unsaved && undo && undo.after === draft && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              onCopy(undo.before)
              setUndo(undefined)
            }}
          >
            <Undo2 aria-hidden className="size-3.5" />
            {t('Undo')}
          </Button>
        )}
      </div>
      {open && (
        <div className="space-y-3 rounded-xl bg-surface-sunken p-3">
          <p className="text-xs text-secondary">
            {sources.length
              ? t('Only the text is copied. Edit it before saving.')
              : t('No other Bot of yours has saved instructions.')}
          </p>
          {(sources.length > 6 || query) && (
            <InputGroup>
              <InputGroupInput
                type="search"
                aria-label={t('Search Bots')}
                placeholder={t('Search Bots')}
                value={query}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.preventDefault()
                }}
                onChange={(event) => {
                  search(event.target.value)
                  select('')
                }}
              />
            </InputGroup>
          )}
          {sources.length > 0 && !visible.length && <p role="status">{t('No results')}</p>}
          <div
            className="max-h-52 space-y-1 overflow-auto empty:hidden"
            role="group"
            aria-label={t('Choose a Bot')}
          >
            {visible.map((row) => (
              <button
                type="button"
                key={row.sessionId}
                aria-pressed={selected === row.sessionId}
                onClick={() => select(row.sessionId)}
                className="flex w-full items-center gap-2 rounded-lg p-2 text-start hover:bg-state-hover aria-pressed:bg-state-selected focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus"
              >
                <AgentAvatar
                  agentId={row.sessionId}
                  avatar={row.avatar}
                  avatarBackground={row.avatarBackground}
                  size={32}
                />
                <span className="min-w-0">
                  <span dir="auto" className="block truncate text-[13px] font-semibold">
                    {row.title || t('Bot|deviceApps')}
                  </span>
                  <span dir="auto" className="block truncate text-xs text-secondary">
                    {row.instructions?.slice(0, 110)}
                  </span>
                </span>
              </button>
            ))}
          </div>
          {text && (
            <>
              <p
                tabIndex={0}
                dir="auto"
                className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-sheet p-3 text-[13px]"
              >
                {text}
              </p>
              <div className="flex flex-wrap gap-2">
                {draft.trim() && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={full}
                    onClick={() => apply(combined)}
                  >
                    {t('Add at the end')}
                  </Button>
                )}
                <Button type="button" size="sm" variant="secondary" onClick={() => apply(text)}>
                  {draft.trim() ? t('Replace') : t('Copy')}
                </Button>
              </div>
              {full && (
                <p role="status" className="text-xs text-secondary">
                  {t('The combined instructions exceed 8,000 characters.')}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
