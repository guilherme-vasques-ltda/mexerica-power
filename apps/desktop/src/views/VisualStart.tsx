import { MessageSquare, Network, Palette } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../components/ui/button'
import { t } from '../i18n'

type Props = {
  map?: boolean
  empty: boolean
  busy: boolean
  create: (example: boolean) => void
  ask?: (prompt: string, options?: { send?: boolean }) => void
}

export function VisualStart({ map, empty, busy, create, ask }: Props) {
  const [request, setRequest] = useState('')
  const Icon = map ? Network : Palette
  const hint = map
    ? t('Who handles each step of an order?')
    : t('How will a customer confirm pickup?')
  const description = map
    ? t('See the steps, who is responsible and where work gets stuck.')
    : t('Try what your customer will see and click before going live.')

  return (
    <section
      className={
        empty
          ? 'm-auto flex w-full max-w-xl flex-col gap-5 p-6'
          : 'flex flex-wrap items-center gap-3 p-4'
      }
    >
      {empty && (
        <div className="w-fit rounded-2xl bg-surface-sunken p-3">
          <Icon size={32} className="text-link" />
        </div>
      )}
      <div className="flex-1">
        {empty && (
          <h2 className="mb-1 text-2xl font-semibold text-main">
            {map ? t('Architecture') : t('Designs')}
          </h2>
        )}
        <p className="text-sm text-secondary">{description}</p>
        <p className="mt-1 text-xs text-tertiary">{t('Saved items are visible to the team.')}</p>
      </div>
      {ask && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!request.trim()) return
            const action = map ? t('Create a process map') : t('Create a clickable prototype')

            ask(`${action} — ${request.trim()}`, { send: true })
          }}
        >
          <input
            aria-label={hint}
            placeholder={hint}
            className="min-w-0 flex-1 rounded-lg border border-main bg-main px-3 py-2 text-sm text-main outline-none placeholder:text-tertiary focus:border-line-focus focus:ring-1 focus:ring-line-focus sm:min-w-64"
            required
            value={request}
            onChange={(e) => setRequest(e.target.value)}
          />
          <Button type="submit" disabled={!request.trim()} size="sm">
            <MessageSquare size={15} aria-hidden />
            {t('Ask Mexerica')}
          </Button>
        </form>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={request.trim() ? 'secondary' : 'primary'}
          disabled={busy}
          onClick={() => create(true)}
        >
          {t('Use example')} · {map ? t('Order flow') : t('Store pickup')}
        </Button>
        {empty && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => create(false)}>
            {t('Start from scratch')}
          </Button>
        )}
      </div>
    </section>
  )
}
