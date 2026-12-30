// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { MEETINGS_CATEGORY } from '../../../../../packages/personal-areas/src/meeting-note'
import {
  savedPageUrl,
  SAVED_PAGE_CATEGORY,
} from '../../../../../packages/personal-areas/src/saved-page'
import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { MAX_BODY } from './contract'
import { SavedPageSummary } from './SavedPageSummary'

import type { NoteFields } from './contract'

/** Folding is only a reading view. Editing always uses the original, complete text. */
export function NoteBody({
  draft,
  readOnly,
  canRequestSummary,
  edit,
}: {
  draft: NoteFields
  readOnly: boolean
  canRequestSummary: boolean
  edit: (next: Partial<NoteFields>) => void
}) {
  const [editing, setEditing] = useState(false)
  const { body, category } = draft
  const marker = `\n\n${t('Transcript')}\n`
  const at = category === MEETINGS_CATEGORY ? body.indexOf(marker) : -1
  const link = category === SAVED_PAGE_CATEGORY ? savedPageUrl(body.split('\n', 1)[0]) : null

  if (at >= 0 && !editing)
    return (
      <section className="flex flex-col gap-4 text-[15px] leading-relaxed [overflow-wrap:anywhere]">
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          onClick={() => setEditing(true)}
        >
          {t('Edit')}
        </Button>
        <p className="whitespace-pre-wrap">{body.slice(0, at)}</p>
        <details>
          <summary className="cursor-pointer py-2 text-[13px] font-semibold text-secondary">
            {t('Transcript')}
          </summary>
          <p className="whitespace-pre-wrap">{body.slice(at + marker.length)}</p>
        </details>
      </section>
    )

  return (
    <>
      {link && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              void api.appOpenExternal(link.href).catch(() => toast.error(t('Failed to open link')))
            }
          >
            {t('Open in browser')}
          </Button>
          {canRequestSummary && <SavedPageSummary link={link} />}
        </div>
      )}
      <textarea
        autoFocus={editing}
        className="min-h-[280px] w-full resize-y rounded-md border border-transparent bg-transparent py-3 text-[15px] leading-relaxed outline-none [field-sizing:content] focus:border-line-focus"
        aria-label={t('Note text')}
        placeholder={t('Write here…')}
        value={body}
        maxLength={MAX_BODY}
        readOnly={readOnly}
        onChange={(event) => {
          setEditing(true)
          edit({ body: event.target.value })
        }}
      />
    </>
  )
}
