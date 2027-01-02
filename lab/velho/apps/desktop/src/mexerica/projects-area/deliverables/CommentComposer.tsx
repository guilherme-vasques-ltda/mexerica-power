// The text box of a comment or reply on a deliverable (MEP-1306), with its send and cancel actions.
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { t } from '../../../i18n'

import { COMMENT_LIMITS } from './contract'

export function CommentComposer({
  label,
  action,
  busy,
  maxLength = COMMENT_LIMITS.body,
  onSubmit,
  onCancel,
}: {
  label: string
  action: string
  busy: boolean
  maxLength?: number
  onSubmit: (body: string) => Promise<unknown>
  onCancel?: () => void
}) {
  const [body, setBody] = useState('')
  const ready = body.trim().length > 0 && !busy
  const submit = () => {
    if (!ready) return
    void onSubmit(body).then(
      () => setBody(''),
      () => {},
    )
  }

  return (
    <div className="space-y-2">
      <textarea
        aria-label={label}
        placeholder={label}
        className={`${fieldClass} w-full resize-y px-3 py-2 text-[12.5px]`}
        rows={2}
        value={body}
        maxLength={maxLength}
        disabled={busy}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit()
          if (event.key === 'Escape' && onCancel) onCancel()
        }}
      />
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button size="xs" variant="ghost" disabled={busy} onClick={onCancel}>
            {t('Cancel')}
          </Button>
        )}
        <Button size="xs" variant="primary" disabled={!ready} onClick={submit}>
          {action}
        </Button>
      </div>
    </div>
  )
}
