// The approved card is immutable. Corrections are a separate draft for a fresh review.
import { useState } from 'react'

import { t } from '../../../i18n'
import { Button } from '../../ui/button'

import type { distributionDraft } from './distribution-requests'

export function DistributionDraft({
  draft,
  cancel,
}: {
  draft: NonNullable<ReturnType<typeof distributionDraft>>
  cancel: () => void
}) {
  const [items, setItems] = useState(draft.requests)
  const [status, setStatus] = useState('')
  const changed = items.some((item, index) => item.prompt !== draft.requests[index].prompt)
  const copy = async () => {
    const intro = draft.portuguese
      ? 'Revise estes pedidos e mostre a nova distribuição antes de enviar.'
      : 'Review these requests and show the new distribution before sending.'
    const message = [intro, ...items.map((item) => item.title + '\n' + item.prompt)].join('\n\n')

    try {
      await navigator.clipboard.writeText(message)
      setStatus(t('Copied'))
    } catch {
      setStatus(t('Copy failed'))
    }
  }

  return (
    <div className="space-y-2 text-[13px]">
      <p>
        {t('Copy your edits, reject the original and paste the new request in the conversation.')}
      </p>
      {items.map((item, index) => (
        <label key={item.title} className="block">
          <bdi>{item.title}</bdi>
          <textarea
            className="mt-1 block w-full rounded-lg border border-line-control bg-surface p-2 text-main outline-none focus:border-line-focus focus:ring-2 focus:ring-line-focus"
            rows={3}
            dir="auto"
            value={item.prompt}
            onChange={(event) => {
              const prompt = event.target.value

              setStatus('')
              setItems(items.map((row, i) => (i === index ? { ...row, prompt } : row)))
            }}
          />
        </label>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => void copy()}
          disabled={!changed || items.some((item) => !item.prompt.trim())}
        >
          {t('Copy')}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={cancel}>
          {t('Cancel')}
        </Button>
        <span role="status">{status}</span>
      </div>
    </div>
  )
}
