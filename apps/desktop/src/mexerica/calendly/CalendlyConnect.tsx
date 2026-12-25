import { ExternalLink } from 'lucide-react'
import { useState } from 'react'

import { CALENDLY_KEYS_URL } from '../../../shared/mexerica/calendly'
import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { ConnectStep } from '../connector-accounts/ConnectStep'

import { calendlyScopeText } from './copy'
import { useConnectCalendly } from './use-calendly'

/** The three steps to connect with a personal key: create it, tick the permissions, paste it. */
export function CalendlyConnect({
  teamId,
  scopes,
  onDone,
}: {
  teamId: string
  scopes: string[]
  onDone?: () => void
}) {
  const [key, setKey] = useState('')
  const connect = useConnectCalendly(teamId)
  const submit = () => {
    if (connect.isPending || !key.trim()) return
    connect.mutate(key.trim(), {
      onSuccess: () => {
        setKey('')
        onDone?.()
      },
    })
  }

  return (
    <ol className="space-y-4 rounded-xl border border-line-control/60 bg-surface-sheet px-4 py-4">
      <ConnectStep n={1} title={t('Open Calendly and create a personal key')}>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => void api.appOpenExternal(CALENDLY_KEYS_URL)}
        >
          <ExternalLink aria-hidden size={14} />
          {t('Open Calendly')}
        </Button>
        <p className="text-[12px] text-tertiary">
          {t(
            'In Calendly, open Integrations › API and webhooks and create a personal key. It shows only once: copy it right away.',
          )}
        </p>
      </ConnectStep>
      <ConnectStep n={2} title={t('Tick these permissions')}>
        <ul className="grid gap-1 sm:grid-cols-2">
          {scopes.map((scope) => (
            <li key={scope} className="flex items-baseline gap-2 text-[12.5px]">
              <span aria-hidden className="text-success">
                ✓
              </span>
              <span className="min-w-0">
                <span className="block text-main">{calendlyScopeText(scope)}</span>
                <span className="block text-[11px] text-tertiary">
                  {t('In Calendly: {name}', { name: scope })}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </ConnectStep>
      <ConnectStep n={3} title={t('Paste the key here')}>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <InputGroup className="min-w-56 flex-1">
            <InputGroupInput
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              aria-label={t('Calendly key')}
              placeholder={t('Calendly key')}
              onChange={(event) => setKey(event.target.value)}
            />
          </InputGroup>
          <Button type="submit" size="sm" disabled={connect.isPending || !key.trim()}>
            {connect.isPending ? t('Checking…') : t('Connect')}
          </Button>
        </form>
        <p className="text-[12px] text-tertiary">
          {t(
            'The key goes straight to the Mexerica server, is kept protected and never comes back to the app or to the Bots.',
          )}
        </p>
      </ConnectStep>
    </ol>
  )
}
