// The objects a post carries, under it (#6602), as Mexerica's design has them: an open question
// first, the rest revealed in the post itself, in an order that holds while the reader works.
import { useQueries } from '@tanstack/react-query'
import clsx from 'clsx'
import { ChevronDown } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { EntityRow } from '../../components/channels/EntityRefs'
import { t } from '../../i18n'
import { entityRefQuery } from '../../lib/query/entityRefs'

import { orderEntities, SHOWN, waitsOnViewer } from './order'

import type { EntityRef, ResolvedEntityRef } from '../../api/entity-ref-types'
import type { OpenEntity } from '../../components/channels/EntityRefs'
import type { RefObject } from 'react'

const key = (ref: EntityRef) => `${ref.kind}:${ref.id}`

function moreLabel(hidden: number, questions: number) {
  const items =
    hidden === 1 ? t('Show 1 more item') : t('Show {count} more items', { count: hidden })

  if (questions === 0) return items

  return `${items} · ${
    questions === 1 ? t('1 question waiting') : t('{count} questions waiting', { count: questions })
  }`
}

function MoreToggle({
  ref,
  open,
  controls,
  label,
  urgent,
  onToggle,
}: {
  ref: RefObject<HTMLButtonElement | null>
  open: boolean
  controls: string
  label: string
  urgent: boolean
  onToggle: () => void
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      className="relative flex min-h-10 w-full items-center justify-center gap-1.5 px-3 py-2 text-[13px] text-secondary outline-none transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus"
    >
      <span className="absolute top-0 right-0 left-0 h-px bg-line-control/60" />
      <span className={clsx(urgent && 'font-medium text-status-attention')}>{label}</span>
      <ChevronDown
        size={14}
        className={clsx('shrink-0 transition-transform', open && 'rotate-180')}
        aria-hidden
      />
    </button>
  )
}

/** Under a post: its objects, the first three showing and the rest a click away, in place. */
export function EntityList({
  teamId,
  refs,
  onOpen,
}: {
  teamId: string
  refs: EntityRef[]
  onOpen?: OpenEntity
}) {
  const results = useQueries({ queries: refs.map((ref) => entityRefQuery(teamId, ref)) })
  const resolved: (ResolvedEntityRef | undefined)[] = results.map(
    ({ data, isError }, i) => data ?? (isError ? { ...refs[i], accessible: false } : undefined),
  )
  const refsKey = refs.map(key).join(',')
  // Ordered once, when every object has been read; later changes leave each row where it is.
  const [ordered, setOrdered] = useState<{ key: string; refs: EntityRef[] } | null>(null)

  if (ordered?.key !== refsKey && resolved.every(Boolean))
    setOrdered({ key: refsKey, refs: orderEntities(refs, resolved) })
  const shownRefs = ordered?.key === refsKey ? ordered.refs : refs
  const of = new Map(refs.map((ref, i) => [key(ref), resolved[i]]))
  const [open, setOpen] = useState(false)
  const restId = useId()
  const rest = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const moved = useRef(false)
  const more = shownRefs.length > SHOWN
  const hidden = shownRefs.slice(SHOWN)
  const questions = hidden.filter((ref) => waitsOnViewer(of.get(key(ref)))).length

  // Opening moves to the first row it shows; closing, back to the button.
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    if (open) rest.current?.querySelector<HTMLElement>('button')?.focus()
    else toggle.current?.focus()
  }, [open])
  const row = (ref: EntityRef, i: number) => (
    <EntityRow key={key(ref)} teamId={teamId} entity={ref} onOpen={onOpen} divided={i > 0} />
  )

  return (
    <div
      className={clsx(
        'mt-1 w-full max-w-[455px] overflow-hidden rounded-xl',
        refs.length === 1 && resolved[0]?.accessible === false
          ? 'border border-dashed border-line-control'
          : 'surface-raised bg-surface-raised',
      )}
    >
      {shownRefs.slice(0, SHOWN).map(row)}
      {more && open && (
        <div id={restId} ref={rest}>
          {hidden.map((ref, i) => row(ref, i + SHOWN))}
        </div>
      )}
      {more && (
        <MoreToggle
          ref={toggle}
          open={open}
          controls={restId}
          label={open ? t('Show less') : moreLabel(hidden.length, questions)}
          urgent={!open && questions > 0}
          onToggle={() => {
            moved.current = true
            setOpen(!open)
          }}
        />
      )}
    </div>
  )
}
