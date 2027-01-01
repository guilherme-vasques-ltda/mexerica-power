import { useState } from 'react'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { locale, t } from '../../i18n'

import { matches } from './links'
import type { Item, Link } from './links'

function Caption<T>({ item }: { item: Item<T> }) {
  return (
    <span className="min-w-0 break-words text-start text-xs">
      <span className="text-secondary">
        {item.caption} · {new Date(item.updatedAt).toLocaleDateString(locale)}{' '}
      </span>
      <span className="whitespace-pre-wrap">{item.title}</span>
    </span>
  )
}

export function ReferencePicker<T>({
  items,
  selected,
  onChange,
  max,
  disabled,
}: {
  items: Item<T>[]
  selected: Link<T>[]
  onChange: (links: Link<T>[]) => void
  max: number
  disabled: boolean
}) {
  const [search, setSearch] = useState('')

  if (!items.length) return null
  const found = items.filter((item) => matches(item.title, search))

  return (
    <details className="rounded-lg border border-line-control p-2 text-xs">
      <summary className="cursor-pointer">
        {t('Citations')} · {selected.length}
      </summary>
      <input
        type="search"
        aria-label={t('Search')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className={fieldClass + ' my-2 h-8 w-full'}
        placeholder={t('Search')}
      />
      <div className="max-h-48 space-y-2 overflow-auto">
        {!found.length && <p>{t('No results')}</p>}
        {found.map((item) => {
          const checked = selected.some((ref) => ref.id === item.id)

          return (
            <label key={item.id} className="flex items-start gap-2">
              <input
                type="checkbox"
                disabled={disabled || (!checked && selected.length >= max)}
                checked={checked}
                onChange={() =>
                  onChange(
                    checked
                      ? selected.filter((ref) => ref.id !== item.id)
                      : [...selected, { id: item.id, revision: item.revision }],
                  )
                }
              />
              <Caption item={item} />
            </label>
          )
        })}
      </div>
    </details>
  )
}

export function ReferenceSummary<T>({
  source,
  items,
  back,
  confirm,
  reviewed,
  open,
}: {
  source: Item<T>
  items: Item<T>[]
  back: Item<T>[]
  confirm?: (refs: Link<T>[]) => void
  reviewed?: string
  open?: (id: string) => void
}) {
  const [all, setAll] = useState(false)
  const targets = new Map(items.map((item) => [item.id, item]))
  const links = source.references.flatMap((ref) => {
    const target = targets.get(ref.id)

    return target ? [{ target, stale: target.reviewable && target.revision !== ref.revision }] : []
  })
  const show = (item: Item<T>) =>
    open ? (
      <button type="button" className="text-start hover:underline" onClick={() => open(item.id)}>
        <Caption item={item} />
      </button>
    ) : (
      <Caption item={item} />
    )

  return (
    <div className="space-y-1 text-xs">
      {links.length > 0 && (
        <details>
          <summary className="cursor-pointer text-action-primary">
            {t('Citations')} · {links.length}
            {links.some((link) => link.stale) && confirm && <strong> · {t('Needs review')}</strong>}
          </summary>
          {links.map(({ target, stale }) => (
            <div key={target.id} className="my-1 rounded-lg border border-line-control p-2">
              {show(target)}
              {stale && confirm && (!open || reviewed === target.id) && (
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  onClick={() =>
                    confirm(
                      source.references.map((ref) =>
                        ref.id === target.id ? { id: target.id, revision: target.revision } : ref,
                      ),
                    )
                  }
                >
                  {t('Mark as reviewed')}
                </Button>
              )}
            </div>
          ))}
        </details>
      )}
      {!!back.length && (
        <details>
          <summary className="cursor-pointer text-action-primary">
            {t('Cited by')} · {back.length}
          </summary>
          {back.slice(0, all ? back.length : 4).map((item) => (
            <div key={item.id} className="my-1 rounded-lg border border-line-control p-2">
              {show(item)}
            </div>
          ))}
          {!all && back.length > 4 && (
            <Button type="button" size="xs" variant="ghost" onClick={() => setAll(true)}>
              {t('Show all')}
            </Button>
          )}
        </details>
      )}
    </div>
  )
}
