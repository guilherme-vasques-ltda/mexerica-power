import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import { fullFrame, reviewTime } from './frames'
import { ReviewImage } from './ReviewImage'

import type { Crop } from './frames'
import type { Note } from './reviewNotes'

export type Edit = Note & { crop?: Crop }

export function ReviewEditor({
  edit,
  change,
  onSave,
  busy,
  focus,
}: {
  edit: Edit
  change: (edit?: Edit) => void
  onSave: () => void
  busy: boolean
  /** Opened by the person just now, not brought back with the panel. */
  focus: boolean
}) {
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy && (edit.text.trim() || edit.image)) onSave()
      }}
    >
      <label className="flex flex-col gap-1 text-xs text-secondary">
        <span>
          {t('Comment')} <bdi dir="ltr">{reviewTime(edit.time)}</bdi>
        </span>
        <textarea
          autoFocus={focus}
          rows={2}
          className={`${fieldClass} resize-y py-1.5`}
          maxLength={2000}
          dir="auto"
          value={edit.text}
          disabled={busy}
          onChange={(event) => change({ ...edit, text: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey))
              event.currentTarget.form?.requestSubmit()
          }}
        />
      </label>
      {edit.image && (
        <div className="space-y-2">
          <ReviewImage
            image={edit.image}
            crop={edit.crop}
            change={(crop) => change({ ...edit, crop })}
            disabled={busy}
          />
        </div>
      )}
      <div className="sticky -bottom-2 flex flex-wrap gap-2 bg-surface-raised py-2">
        <Button
          size="sm"
          variant="secondary"
          type="submit"
          disabled={busy || !(edit.text.trim() || edit.image)}
        >
          {t('Save')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          type="button"
          disabled={busy}
          onClick={() => change(undefined)}
        >
          {t('Cancel')}
        </Button>
        {edit.image && (
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={busy}
            aria-pressed={!!edit.crop}
            onClick={() => change({ ...edit, crop: edit.crop ? undefined : fullFrame })}
          >
            {t('Select region')}
          </Button>
        )}
        {edit.image && (
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={busy}
            onClick={() =>
              change({ id: edit.id, time: edit.time, text: edit.text, source: edit.source })
            }
          >
            {t('Remove screenshot')}
          </Button>
        )}
      </div>
    </form>
  )
}
