import clsx from 'clsx'
import { CircleCheck, Loader2, Plus, Sparkles } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { statusText } from './texts'

import type { Interview, InterviewCase } from '../../../shared/mexerica/bot-interview'

/** What the right side shows: a suggested case, a tried one or an empty form. */
export type Picked = { draft: InterviewCase } | { id: string } | 'new'

function Row({
  title,
  status,
  passed = false,
  chosen,
  onPick,
}: {
  title: string
  status: string
  passed?: boolean
  chosen: boolean
  onPick: () => void
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={chosen ? 'true' : undefined}
        onClick={onPick}
        className={clsx(
          'w-full rounded-lg px-2.5 py-2 text-left outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus',
          chosen && 'bg-state-selected',
        )}
      >
        <span dir="auto" className="block truncate text-[12.5px] font-medium text-main">
          {title}
        </span>
        <span className="flex items-center gap-1 text-[11.5px] text-tertiary">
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
  onPick,
  suggesting,
  onSuggest,
}: {
  drafts: InterviewCase[]
  items: Interview[]
  picked: Picked
  onPick: (picked: Picked) => void
  suggesting: boolean
  onSuggest: () => void
}) {
  return (
    <div className="flex w-[220px] shrink-0 flex-col gap-2">
      <Button type="button" size="sm" variant="secondary" disabled={suggesting} onClick={onSuggest}>
        {suggesting ? (
          <Loader2 aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
        ) : (
          <Sparkles aria-hidden className="size-3.5" />
        )}
        {suggesting ? t('Writing cases…') : t('Suggest 3 cases')}
      </Button>
      <Button type="button" size="sm" variant="secondary" onClick={() => onPick('new')}>
        <Plus aria-hidden className="size-3.5" />
        {t('Write a case')}
      </Button>
      {drafts.length + items.length > 0 && (
        <ul aria-label={t('Cases')} className="space-y-1">
          {drafts.map((draft, index) => (
            <Row
              key={`draft-${String(index)}`}
              title={draft.title}
              status={t('Suggested, not tested yet')}
              chosen={picked !== 'new' && 'draft' in picked && picked.draft === draft}
              onPick={() => onPick({ draft })}
            />
          ))}
          {items.map((item) => (
            <Row
              key={item.id}
              title={item.title}
              status={statusText(item)}
              passed={item.verdict === 'passed' && item.current}
              chosen={picked !== 'new' && 'id' in picked && picked.id === item.id}
              onPick={() => onPick({ id: item.id })}
            />
          ))}
        </ul>
      )}
    </div>
  )
}
