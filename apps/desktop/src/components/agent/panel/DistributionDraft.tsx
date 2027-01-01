// The approved card is immutable. Corrections are a separate draft for a fresh review.
import { useState } from 'react'

import { t } from '../../../i18n'
import { Button } from '../../ui/button'

const headers = [
  'Conferir pedidos antes de enviar. Esta aprovação só distribui o trabalho.',
  'Review requests before sending. This only approves assigning the work.',
]

export function distributionDraft(value: unknown) {
  if (typeof value !== 'string' || value.length > 4000) return null
  const [intro, ...parts] = value.split('\n\n')

  if (!headers.includes(intro.split('\n')[0]) || !parts.length) return null
  const requests: { title: string; prompt: string }[] = []

  for (const [index, part] of parts.entries()) {
    const [title, ...lines] = part.split('\n')
    const prompts = lines.filter((line) => line.startsWith('"') && line.endsWith('"'))

    if (!title.startsWith(String(index + 1) + '. "') || prompts.length !== 1) return null
    try {
      const prompt: unknown = JSON.parse(prompts[0])

      if (typeof prompt !== 'string' || !prompt.trim()) return null
      requests.push({ title, prompt })
    } catch {
      return null
    }
  }

  return { requests, portuguese: intro.startsWith(headers[0]) }
}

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
            className="mt-1 block w-full rounded-lg border border-line-control bg-surface p-2 text-main"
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
