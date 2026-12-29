import { Input } from '@base-ui/react/input'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

export function RequestPeriodEditor({
  initial,
  onCancel,
  onConfirm,
}: {
  initial: string
  onCancel: () => void
  onConfirm: (text: string) => void
}) {
  const [draft, setDraft] = useState(initial)
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => field.current?.focus(), [])

  return (
    <form
      className="flex flex-col gap-2"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        onCancel()
      }}
      onSubmit={(event) => {
        event.preventDefault()
        if (draft.trim()) onConfirm(draft.trim())
      }}
    >
      <Input
        ref={field}
        className={`h-8 ${fieldClass}`}
        aria-label={t('Edit answer')}
        dir="auto"
        value={draft}
        maxLength={280}
        onChange={(event) => setDraft(event.currentTarget.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" type="submit" disabled={!draft.trim()}>
          {t('Send answer')}
        </Button>
        <Button variant="ghost" size="sm" type="button" onClick={onCancel}>
          {t('Cancel')}
        </Button>
      </div>
    </form>
  )
}
