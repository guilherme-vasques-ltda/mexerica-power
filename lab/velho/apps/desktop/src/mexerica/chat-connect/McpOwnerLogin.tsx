import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import { ownerCard } from './owner-card'

import type { Origin, OwnerChannel } from './owner-card'

type Card = ReturnType<typeof ownerCard>
type Preview = Awaited<ReturnType<Card['prepare']>>
type Result = Awaited<ReturnType<Card['confirm']>>

export function McpOwnerLogin({
  origin,
  channel,
  bot,
}: {
  origin: Origin
  channel: OwnerChannel
  bot: string
}) {
  const [input, setInput] = useState('')
  const [card, setCard] = useState<Card>()
  const [plan, setPlan] = useState<Preview>()
  const [result, setResult] = useState<Result>()
  const [busy, setBusy] = useState(false)

  useEffect(() => () => card?.cancel(), [card])

  async function prepare() {
    const attempt = ownerCard(origin, channel)

    setBusy(true)
    setCard(attempt)
    try {
      setPlan(await attempt.prepare(input))
    } catch {
      setResult('unavailable')
    } finally {
      setBusy(false)
    }
  }

  async function confirm() {
    if (!card || !plan) return
    setBusy(true)
    try {
      setResult(await card.confirm())
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    card?.cancel()
    setCard(undefined)
    setPlan(undefined)
    setResult(undefined)
    setBusy(false)
  }

  if (result)
    return (
      <div className="space-y-2 text-[13px] text-main">
        <p role="status">
          {result === 'applied'
            ? t('Connected')
            : result === 'authorization_required'
              ? t('Sign in required')
              : result === 'denied'
                ? t('This Bot cannot use what you chose.')
                : t('Not connected')}
        </p>
        {result !== 'applied' && (
          <Button size="sm" variant="secondary" onClick={reset}>
            {t('Try again')}
          </Button>
        )}
      </div>
    )

  return (
    <div className="space-y-2 text-[13px] text-main">
      {plan ? (
        <div className="space-y-1 break-all">
          <p>
            {t('Name')}: {plan.name}
          </p>
          <p>
            {t('URL')}: {plan.resource}
          </p>
          <p>
            {t('Provider')}: {plan.issuer}
          </p>
          <p>
            {t('This Bot')}: {bot}
          </p>
          <p>
            {t('Permissions')}: {t('Read')} ({plan.scopes.join(', ')})
          </p>
        </div>
      ) : (
        <label className="block">
          {t('URL')}
          <input
            className={inputClasses}
            value={input}
            placeholder="https://example.com"
            disabled={busy}
            onChange={(event) => setInput(event.target.value)}
          />
        </label>
      )}
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={busy || !input.trim()}
          onClick={() => void (plan ? confirm() : prepare())}
        >
          {busy ? t('Checking…') : plan ? t('Sign in') : t('Continue')}
        </Button>
        {plan && !busy && (
          <Button size="sm" variant="secondary" onClick={reset}>
            {t('Cancel')}
          </Button>
        )}
      </div>
    </div>
  )
}
