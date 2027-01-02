import clsx from 'clsx'
import { CircleCheck, Loader2, Plus, Sparkles } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { statusText } from './texts'

import type { Interview, InterviewCase } from '../../../shared/mexerica/bot-interview'

/** A suggested case with what the person changed in it. */
export type CaseDraft = InterviewCase & { key: string; edited: boolean }

/** What the right side shows: a suggested case, a tried one or an empty form. */
export type Picked = { draft: string } | { id: string } | 'new'

function Row({
  title,
  status,
  passed = false,
  chosen,
  locked,
  onPick,
}: {
  title: string
  status: string
  passed?: boolean
  chosen: boolean
  locked: boolean
  onPick: () => void
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={chosen ? 'true' : undefined}
        disabled={locked}
        onClick={onPick}
        className={clsx(
          'w-full rounded-lg px-2.5 py-2 text-left outline-none transition-colors enabled:hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus disabled:cursor-not-allowed disabled:opacity-50',
          chosen && 'bg-state-selected',
        )}
      >
        <span dir="auto" className="block truncate text-[12.5px] font-medium text-main">
          {title}
        </span>
        <span className="flex items-center gap-1 text-[12px] text-tertiary">
          {passed && <CircleCheck aria-hidden className="size-3 shrink-0 text-status-success" />}
          {status}
        </span>
      </button>
    </li>
  )
}

/** The suggested cases not tried yet, then the ones tried, newest first. */
export function CaseList({
  drafts,
  items,
  picked,
  locked,
  onPick,
  suggesting,
  onSuggest,
}: {
  drafts: CaseDraft[]
  items: Interview[]
  picked: Picked
  /** New instructions are being written or saved for the case on screen. */
  locked: boolean
  onPick: (picked: Picked) => void
  suggesting: boolean
  onSuggest: () => void
}) {
  return (
    <div className="flex w-[220px] shrink-0 flex-col gap-2">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={suggesting}
        focusableWhenDisabled
        onClick={onSuggest}
      >
        {suggesting ? (
          <Loader2 aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
        ) : (
          <Sparkles aria-hidden className="size-3.5" />
        )}
        {suggesting ? t('Writing cases…') : t('Suggest 3 cases')}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={locked}
        onClick={() => onPick('new')}
      >
        <Plus aria-hidden className="size-3.5" />
        {t('Write a case')}
      </Button>
      {drafts.length + items.length > 0 && (
        <ul aria-label={t('Cases')} className="space-y-1">
          {drafts.map((draft) => (
            <Row
              key={draft.key}
              title={draft.title}
              status={t('Suggested, not tested yet')}
              chosen={picked !== 'new' && 'draft' in picked && picked.draft === draft.key}
              locked={locked}
              onPick={() => onPick({ draft: draft.key })}
            />
          ))}
          {items.map((item) => (
            <Row
              key={item.id}
              title={item.title}
              status={statusText(item)}
              passed={item.verdict === 'passed' && item.current}
              chosen={picked !== 'new' && 'id' in picked && picked.id === item.id}
              locked={locked}
              onPick={() => onPick({ id: item.id })}
            />
          ))}
        </ul>
      )}
    </div>
  )
}
