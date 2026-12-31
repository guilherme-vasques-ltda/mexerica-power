// The title and the description, edited where they are read. Remote Markdown is shown with raw
// HTML and diagrams off.
import { useLayoutEffect, useRef } from 'react'

import { MessageResponse } from '../../../components/agent/MessageResponse'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { withNames } from './text'

import type { Person } from '../../../../shared/mexerica/project-issues/model'
import type { Editable } from './useEditable'

function useGrow(value: string) {
  const ref = useRef<HTMLTextAreaElement>(null)

  useLayoutEffect(() => {
    const field = ref.current

    if (!field) return
    field.style.height = 'auto'
    field.style.height = `${field.scrollHeight}px`
  }, [value])

  return ref
}

function Trouble({ field }: { field: Editable }) {
  if (field.theirs !== null)
    return (
      <div role="alert" className="mt-2 rounded-xl border border-line-control bg-surface-muted p-3">
        <p className="text-[13px] font-semibold text-main">
          {t('This changed in Linear while you were typing')}
        </p>
        <p
          className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words text-[13px] text-secondary"
          dir="auto"
        >
          {field.theirs || t('(empty)')}
        </p>
        <div className="mt-2 flex gap-2">
          <Button size="sm" onClick={field.keepMine}>
            {t('Keep mine')}
          </Button>
          <Button variant="secondary" size="sm" onClick={field.keepTheirs}>
            {t('Use the one from Linear')}
          </Button>
        </div>
      </div>
    )
  if (!field.failed) return null

  return (
    <p role="alert" className="mt-1 text-[12.5px] text-status-danger">
      {t('Not saved. Your text is still here.')}{' '}
      <Button variant="ghost" size="xs" onClick={field.keepMine}>
        {t('Try again')}
      </Button>
    </p>
  )
}

export function Title({ field, readOnly }: { field: Editable; readOnly: boolean }) {
  const ref = useGrow(field.value)

  return (
    <>
      <textarea
        ref={ref}
        rows={1}
        aria-label={t('Title')}
        dir="auto"
        readOnly={readOnly}
        value={field.value}
        onFocus={readOnly ? undefined : field.start}
        onChange={(event) => field.type(event.target.value.replaceAll('\n', ' '))}
        onBlur={() => (field.value.trim() ? field.leave() : field.cancel())}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape') field.cancel()
          if (event.key === 'Escape' || event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          }
        }}
        className="-mx-2 block w-[calc(100%+16px)] resize-none overflow-hidden rounded-lg bg-transparent px-2 py-1 text-[25px] font-bold leading-tight text-main outline-none enabled:hover:bg-state-hover focus:ring-[1.5px] focus:ring-line-focus read-only:hover:bg-transparent read-only:focus:ring-0"
      />
      <Trouble field={field} />
    </>
  )
}

export function Description({
  field,
  readOnly,
  people,
  teamId,
}: {
  field: Editable
  readOnly: boolean
  people: Person[]
  teamId: string
}) {
  const ref = useGrow(field.value)
  const writing = field.editing

  return (
    <div className="mt-4">
      {writing ? (
        <textarea
          ref={ref}
          autoFocus
          aria-label={t('Description')}
          placeholder={t('Write a description')}
          dir="auto"
          value={field.value}
          onChange={(event) => field.type(event.target.value)}
          onBlur={field.leave}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              field.cancel()
            } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
          className="-mx-2 block min-h-[110px] w-[calc(100%+16px)] resize-none overflow-hidden rounded-lg bg-surface-panel p-2 text-[14px] leading-relaxed text-main outline-none ring-[1.5px] ring-line-focus"
        />
      ) : field.value ? (
        // The text itself opens the editor, and so does the button shown over it.
        <div
          dir="auto"
          onClick={(event) => {
            if (!readOnly && !(event.target as Element).closest('a, button')) field.start()
          }}
          className={
            readOnly ? '' : 'group relative -mx-2 cursor-text rounded-lg p-2 hover:bg-state-hover'
          }
        >
          <MessageResponse teamId={teamId} disableRawHtml disableDiagrams>
            {withNames(field.value, people)}
          </MessageResponse>
          {!readOnly && (
            <Button
              variant="ghost"
              size="xs"
              onClick={field.start}
              className="absolute end-1 top-1 bg-surface-muted opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
            >
              {t('Edit description')}
            </Button>
          )}
        </div>
      ) : readOnly ? (
        <p className="text-[13px] text-tertiary">{t('No description')}</p>
      ) : (
        <button
          type="button"
          onClick={field.start}
          className="-mx-2 block w-[calc(100%+16px)] cursor-text rounded-lg p-2 text-start text-[14px] text-tertiary outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          {t('Write a description')}
        </button>
      )}
      <Trouble field={field} />
    </div>
  )
}
