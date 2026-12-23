import { useId, useState } from 'react'

import { INTERVIEW_TEXT_MAX } from '../../../shared/mexerica/bot-interview'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { Field } from '../../views/settings/shared'
import { inputClasses } from '../../views/settings/styles'

import type { InterviewCase } from '../../../shared/mexerica/bot-interview'

const TITLE_CHARS = 60

const titleOf = (prompt: string) => {
  const line = prompt.trim().split('\n', 1)[0] ?? ''

  return line.length > TITLE_CHARS ? `${line.slice(0, TITLE_CHARS - 1).trimEnd()}…` : line
}

/** A case to write, or a suggested one to change before it runs. */
export function NewCase({
  draft,
  busy,
  onStart,
}: {
  draft?: InterviewCase
  busy: boolean
  onStart: (tried: InterviewCase) => void
}) {
  const hint = useId()
  const [prompt, setPrompt] = useState(draft?.prompt ?? '')
  const [watch, setWatch] = useState(draft?.watch ?? '')

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy || !prompt.trim()) return
        onStart({
          title: draft?.title ?? titleOf(prompt),
          prompt: prompt.trim(),
          watch: watch.trim(),
        })
      }}
    >
      <Field label={t('What you ask')}>
        <textarea
          rows={5}
          maxLength={INTERVIEW_TEXT_MAX}
          value={prompt}
          aria-describedby={hint}
          placeholder={t('Write it as a customer or a colleague would.')}
          onChange={(event) => setPrompt(event.target.value)}
          className={`${inputClasses} block h-auto resize-y py-2 leading-5`}
        />
      </Field>
      <Field label={t('What to look for (optional)')}>
        <textarea
          rows={2}
          maxLength={INTERVIEW_TEXT_MAX}
          value={watch}
          placeholder={t('Example: it asks for the order number.')}
          onChange={(event) => setWatch(event.target.value)}
          className={`${inputClasses} block h-auto resize-y py-2 leading-5`}
        />
      </Field>
      <p id={hint} className="text-[12px] text-tertiary">
        {t('Use made-up data, without passwords or keys.')}
      </p>
      <Button type="submit" size="sm" disabled={busy || !prompt.trim()}>
        {t('Test case')}
      </Button>
    </form>
  )
}
