import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { Switch } from '../../components/ui/Switch'
import { SettingsRow } from '../voice/SettingsCard'

import { sky } from './copy.ts'

import type { JevSource } from './bridge.ts'
import type { SkyKey } from './copy.ts'

/** What leaves this Mac and who receives it, said for the chosen source. */
const SENT_TO: Record<JevSource, SkyKey> = {
  cloud: 'Only filtered screen labels go to Mexerica Cloud. Never what you typed.',
  byok: 'Only filtered screen labels go to TypeSafe. Never what you typed.',
  openrouter:
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.',
  gemini: 'Only filtered screen labels go to Google. Never what you typed.',
  openai:
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.',
}

/** A before and after of the redaction, so "labels" is something the person has seen. */
function Example() {
  const rows = [
    [sky('Button “Send to Ana Souza”'), sky('Button “Send to ▮▮▮▮”')],
    [sky('Button “Export PDF”'), sky('Button “Export PDF”')],
    [sky('Link “Contract 123.456.789-00”'), sky('Link “▮▮▮▮”')],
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
 * turns it on, and turning it on asks once more with the example in view. Choosing another
 * source never widens what is sent, and who receives it is always said. A Google key may be
 * from the free tier, which Mexerica cannot know: then the question warns and waits for a tick.
 */
export function JevConsent({
  source,
  consent,
  disabled,
  onChange,
}: {
  /** The chosen source: the one that receives what is sent. */
  source: JevSource
  consent: boolean
  disabled: boolean
  onChange: (consent: boolean) => void
}) {
  const [asking, setAsking] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const freeKey = source === 'gemini'
  const [example, setExample] = useState(false)

  function close() {
    setAsking(false)
    setAccepted(false)
  }

  function turnOff() {
    close()
    onChange(false)
  }

  return (
    <SettingsRow
      label={sky('Send screen labels to Jev')}
      description={<span data-jev-receiver={source}>{sky(SENT_TO[source])}</span>}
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
      <p className="text-[12px] text-secondary">
        {sky(
          'Only common button and menu words from a fixed Mexerica list go, with the type of each control and the action requested. Any other text, such as names, numbers and titles, is covered first.',
        )}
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
          {freeKey && (
            <div
              data-jev-free-key
              className="space-y-1.5 rounded-md border border-status-warning/40 bg-status-warning/10 p-2.5"
            >
              <p className="text-[12px] font-semibold text-status-warning">
                {sky(
                  'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.',
                )}
              </p>
              <p className="text-[12px] text-secondary">
                {sky(
                  'Use a key from a Google project with billing turned on to keep it out of training.',
                )}
              </p>
              <label className="flex items-center gap-2 text-[12px] text-primary">
                <Checkbox checked={accepted} onCheckedChange={(checked) => setAccepted(checked)} />
                {sky('I understand. My key is paid, or I accept this.')}
              </label>
            </div>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={freeKey && !accepted}
              onClick={() => {
                close()
                onChange(true)
              }}
            >
              {sky('Allow')}
            </Button>
            <Button size="sm" variant="ghost" onClick={close}>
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
