import clsx from 'clsx'
import { Search } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { InputGroup, InputGroupInput } from '../components/ui/input-group'
import { t } from '../i18n'

import { CATEGORY_TEXT, ROLE_TEXT } from './catalogText'
import {
  MEXERIQUINHA_BASE,
  MEXERIQUINHA_CATEGORIES,
  MEXERIQUINHA_ROLES,
  mexeriquinhaNeedsNotice,
  mexeriquinhaUrl,
} from './mexeriquinhas'
import { searchRoles } from './mexeriquinhaSearch'

import type { MexeriquinhaRole } from './mexeriquinhas'
import type React from 'react'

/** A tile's face, in px: small enough for the 64px file, so 120 of them stay light. */
const FACE = 32

const TEXT = { role: ROLE_TEXT, category: CATEGORY_TEXT }

// Catalog order inside each category, categories in the catalog's order.
const GROUPS = MEXERIQUINHA_CATEGORIES.map((category) => ({
  category,
  roles: MEXERIQUINHA_ROLES.filter((role) => role.category === category.id),
}))

/** One choice: the still face, its proper name and what it does. */
function Choice({
  art,
  name,
  detail,
  notice,
  pressed,
  onPick,
  onPreview,
}: {
  art: string
  name: string
  detail?: string
  notice: boolean
  pressed: boolean
  onPick: () => void
  onPreview?: (art: string | null) => void
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      data-mexeriquinha-choice
      onClick={onPick}
      onPointerEnter={onPreview && (() => onPreview(art))}
      className={clsx(
        'flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-line-focus',
        pressed ? 'bg-state-selected ring-1 ring-line-focus' : 'hover:bg-state-hover',
      )}
    >
      <img
        src={mexeriquinhaUrl(art, 'livre-1', FACE)}
        alt=""
        width={FACE}
        height={FACE}
        loading="lazy"
        decoding="async"
        draggable={false}
        className="size-8 shrink-0 object-contain"
      />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-[12.5px] font-medium leading-4 text-main">{name}</span>
        {detail && (
          <span className="line-clamp-2 text-[11.5px] leading-[14px] text-secondary">{detail}</span>
        )}
        {notice && (
          <span className="text-[10.5px] leading-[13px] text-tertiary">
            {t('Does not replace a professional')}
          </span>
        )}
      </span>
    </button>
  )
}

/** How long after opening focus that leaves for outside the dialog is taken back. */
const SETTLE_MS = 600

/**
 * Focuses the search on open. A menu that opened the dialog hands focus back to its trigger as
 * it closes, after the dialog mounted; for a moment, focus leaving the dialog returns here.
 */
function useOpeningFocus(
  input: React.RefObject<HTMLInputElement | null>,
  root: React.RefObject<HTMLDivElement | null>,
  enabled: boolean,
) {
  useEffect(() => {
    const field = input.current

    if (!enabled || !field) return
    const scope = field.closest('[role="dialog"]') ?? root.current
    const claim = (event: FocusEvent) => {
      if (event.target instanceof Node && scope?.contains(event.target)) return
      field.focus({ preventScroll: true })
    }

    field.focus({ preventScroll: true })
    document.addEventListener('focusin', claim)
    const done = setTimeout(() => document.removeEventListener('focusin', claim), SETTLE_MS)

    return () => {
      clearTimeout(done)
      document.removeEventListener('focusin', claim)
    }
  }, [input, root, enabled])
}

/** Moves focus between choices: left and right step, up and down go to the nearest one a row away. */
function moveFocus(event: React.KeyboardEvent<HTMLElement>, list: HTMLElement | null) {
  const choices = [
    ...(list?.querySelectorAll<HTMLButtonElement>('[data-mexeriquinha-choice]') ?? []),
  ]
  const from = choices.indexOf(event.target as HTMLButtonElement)

  if (from < 0) return
  let to: number | undefined

  if (event.key === 'ArrowRight') to = from + 1
  else if (event.key === 'ArrowLeft') to = from - 1
  else if (event.key === 'Home') to = 0
  else if (event.key === 'End') to = choices.length - 1
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp')
    to = rowAway(choices, from, event.key === 'ArrowDown' ? 1 : -1)
  if (to === undefined) return
  event.preventDefault()
  choices[Math.min(Math.max(to, 0), choices.length - 1)]?.focus()
}

/** The choice in the next row (or the previous) closest to this one's column. */
function rowAway(choices: HTMLElement[], from: number, direction: 1 | -1): number {
  const here = choices[from].getBoundingClientRect()
  let best: { index: number; top: number; gap: number } | undefined

  choices.forEach((choice, index) => {
    const box = choice.getBoundingClientRect()
    const beyond = direction === 1 ? box.top > here.top + 2 : box.top < here.top - 2

    if (!beyond) return
    const gap = Math.abs(box.left - here.left)
    const nearer = best && (direction === 1 ? box.top < best.top : box.top > best.top)
    const sameRow = best && Math.abs(box.top - best.top) <= 2

    if (!best || nearer || (sameRow && gap < best.gap)) best = { index, top: box.top, gap }
  })

  // Without layout (or past the last row) a row is one step.
  return best?.index ?? from + direction
}

/**
 * A Bot's character, picked by role: a search on top, then No role and the roles grouped by
 * category, or one list of what the search finds. `value` is the stored avatar; a legacy name,
 * an unknown one or none presses no choice. The list scrolls inside its own box.
 */
export function MexeriquinhaPicker({
  value,
  onPick,
  onPreview,
  autoFocus = true,
  listClassName = 'max-h-[min(340px,45vh)]',
}: {
  value?: string | null
  onPick: (id: string) => void
  /** The art under the pointer, or null once it leaves the list. */
  onPreview?: (art: string | null) => void
  autoFocus?: boolean
  /** Bounds the list's height, so the dialog around it never grows past the window. */
  listClassName?: string
}) {
  const [query, setQuery] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const wanted = query.trim()
  const found = wanted ? searchRoles(wanted, TEXT) : []

  const choice = (role: MexeriquinhaRole) => (
    <Choice
      key={role.id}
      art={role.art}
      name={role.name}
      detail={ROLE_TEXT[role.id] ?? role.en}
      notice={mexeriquinhaNeedsNotice(role.id)}
      pressed={value === role.id}
      onPick={() => onPick(role.id)}
      onPreview={onPreview}
    />
  )

  useOpeningFocus(field, root, autoFocus)
  // The current choice may sit far down its category: bring it into the list's view on open.
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>('[aria-pressed="true"]')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [])
  const grid = 'grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-1'

  return (
    <div ref={root} className="flex min-h-0 flex-col gap-2">
      <InputGroup
        render={<label />}
        className="flex h-8 shrink-0 items-center gap-2 rounded-md border border-main bg-surface px-2 text-[13px] focus-within:border-line-focus"
      >
        <Search aria-hidden className="h-3.5 w-3.5 flex-none text-tertiary" strokeWidth={1.8} />
        <InputGroupInput
          ref={field}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query) {
              // Clears the search first; a second Escape closes the dialog.
              event.preventDefault()
              event.stopPropagation()
              setQuery('')
            } else if (event.key === 'Enter') {
              // Picking is a click on a choice; Enter here must not submit the form around it.
              event.preventDefault()
            } else if (event.key === 'ArrowDown') {
              event.preventDefault()
              list.current?.querySelector<HTMLElement>('[data-mexeriquinha-choice]')?.focus()
            }
          }}
          placeholder={t('Search roles')}
          aria-label={t('Search roles')}
          className="text-main placeholder:text-tertiary"
        />
      </InputGroup>
      <div
        ref={list}
        onKeyDown={(event) => moveFocus(event, list.current)}
        onPointerLeave={onPreview && (() => onPreview(null))}
        className={clsx('-mx-1 min-h-0 overflow-y-auto px-1 py-0.5 scrollbar-thin', listClassName)}
      >
        {wanted ? (
          found.length ? (
            <div className={grid}>{found.map(choice)}</div>
          ) : (
            <p role="status" className="px-2 py-6 text-center text-[12.5px] text-tertiary">
              {t('No role matches “{query}”', { query: wanted })}
            </p>
          )
        ) : (
          <div className="flex flex-col gap-3">
            <div className={grid}>
              <Choice
                art={MEXERIQUINHA_BASE}
                name={t('No role')}
                notice={false}
                pressed={value === MEXERIQUINHA_BASE}
                onPick={() => onPick(MEXERIQUINHA_BASE)}
                onPreview={onPreview}
              />
            </div>
            {GROUPS.map(({ category, roles }) => (
              <section key={category.id} aria-labelledby={`${titleId}-${category.id}`}>
                <h3
                  id={`${titleId}-${category.id}`}
                  className="mb-1 px-2 text-[11.5px] font-medium text-tertiary"
                >
                  {CATEGORY_TEXT[category.id] ?? category.en}
                </h3>
                <div className={grid}>{roles.map(choice)}</div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
