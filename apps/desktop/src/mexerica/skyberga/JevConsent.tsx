import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { SettingsRow } from '../voice/SettingsCard'

import { sky } from './copy.ts'
import { SOURCE_COPY } from './jev-view.ts'

import type { JevSource } from './bridge.ts'

/** A before and after of the redaction, so "labels" is something the person has seen. */
function Example() {
  const rows = [
    [sky('Button “Send to Ana Souza”'), sky('Button “Send to ▮▮▮▮”')],
    [sky('Field “Tax ID 123.456.789-00”'), sky('Field “Tax ID ▮▮▮▮”')],
  ]

  return (
    <table className="w-full text-left text-[12px]">
      <thead className="text-tertiary">
        <tr>
          <th className="pb-1 pr-3 font-medium">{sky('On this Mac')}</th>
          <th className="pb-1 font-medium">{sky('What is sent')}</th>
        </tr>
      </thead>
      <tbody className="font-mono text-[11.5px] text-main">
        {rows.map(([before, after]) => (
          <tr key={before}>
            <td className="py-0.5 pr-3">{before}</td>
            <td className="py-0.5">{after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * The one permission that lets redacted screen labels leave this Mac. Off until the person
 * turns it on, and turning it on asks once more with the example in view. One switch for all
 * five sources: choosing another source never widens what is sent, and who receives it is
 * always said.
 */
export function JevConsent({
  source,
  consent,
  disabled,
  onChange,
  onlyOwnKey = false,
}: {
  /** The chosen source: the one that receives what is sent. */
  source: JevSource
  consent: boolean
  disabled: boolean
  onChange: (consent: boolean) => void
  onlyOwnKey?: boolean
}) {
  const [asking, setAsking] = useState(false)
  const [example, setExample] = useState(false)

  function turnOff() {
    setAsking(false)
    onChange(false)
  }

  return (
    <SettingsRow
      label={sky('Send screen labels to Jev')}
      description={sky(
        onlyOwnKey
          ? 'Only filtered screen labels go to TypeSafe. Never what you typed.'
          : 'Only names of buttons and fields, with personal data and secrets covered before leaving this Mac. Never what you typed. It applies to all five sources.',
      )}
      control={
        <Switch
          checked={consent}
          disabled={disabled}
          label={sky('Send screen labels to Jev')}
          // Turning it off needs no question. Turning it on is never a single click.
          onChange={(next) => (next ? setAsking(true) : turnOff())}
        />
      }
    >
      <p data-jev-receiver={source} className="text-[12px] text-secondary">
        {sky('Chosen source: {source}. The labels go to {receiver}.', {
          source: sky(SOURCE_COPY[source].name),
          receiver: sky(SOURCE_COPY[source].receiver),
        })}
      </p>
      {asking && !disabled ? (
        <div
          role="group"
          aria-label={sky('Allow sending screen labels to Jev?')}
          className="space-y-2 rounded-lg border border-line-control bg-surface-sunken p-3"
        >
          <p className="text-[12.5px] font-semibold text-main">
            {sky('Allow sending screen labels to Jev?')}
          </p>
          <Example />
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                setAsking(false)
                onChange(true)
              }}
            >
              {sky('Allow')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
              {sky('Not now')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <Button
            size="xs"
            variant="ghost"
            aria-expanded={example}
            onClick={() => setExample(!example)}
          >
            {sky(example ? 'Hide the example' : 'See an example of what is sent')}
          </Button>
          {example && <Example />}
        </>
      )}
    </SettingsRow>
  )
}
