import clsx from 'clsx'
import { useState } from 'react'

import { Switch } from '../../components/ui/Switch'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import { costNoticeText, providerName } from './copy'

import type {
  BoxAccount,
  BoxAccountLimits,
  BoxAccountProvider,
} from '../../../shared/mexerica/box-accounts'

/** What the form hands back: the key only when one was typed. */
export type BoxAccountDraft = {
  provider: string
  label: string
  apiKey: string
  limits: BoxAccountLimits
}

const DEFAULT_LIMITS: BoxAccountLimits = {
  maxRunning: 2,
  sizes: [],
  autoStopHours: 8,
  createsPerDay: 5,
}

const whole = (value: string, max: number) => {
  const n = Number(value)

  return Number.isInteger(n) && n >= 1 && n <= max ? n : null
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="flex min-w-[9rem] flex-1 flex-col gap-1 text-[12.5px] text-secondary">
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={inputClasses}
      />
    </label>
  )
}

const credentialExamples = new Map([
  ['beam', '{"token":"…","workspaceId":"…"}'],
  ['buddy', '{"token":"…","workspace":"…"}'],
  ['modal', '{"tokenId":"…","tokenSecret":"…"}'],
  ['railway', '{"token":"…","environmentId":"…"}'],
  ['vercel', '{"token":"…","projectId":"…","teamId":"…"}'],
])

/**
 * Connecting an account, or changing one (`account` given): its provider, name, key and the
 * limits the Bot works within. The key field is always empty; a change keeps the key when it is.
 */
export function BoxAccountForm({
  providers,
  account,
  busy,
  onSubmit,
  onCancel,
}: {
  providers: BoxAccountProvider[]
  account?: BoxAccount
  busy: boolean
  onSubmit: (draft: BoxAccountDraft) => void
  onCancel?: () => void
}) {
  const start = account?.limits ?? DEFAULT_LIMITS
  const [provider, setProvider] = useState(account?.provider ?? providers[0]?.id ?? '')
  const [label, setLabel] = useState(account?.label ?? '')
  const [apiKey, setApiKey] = useState('')
  const [running, setRunning] = useState(String(start.maxRunning))
  const [hours, setHours] = useState(String(start.autoStopHours))
  const [creates, setCreates] = useState(String(start.createsPerDay))
  const [sizes, setSizes] = useState(start.sizes.join(', '))
  const [usd, setUsd] = useState(start.usdPerDay === undefined ? '' : String(start.usdPerDay))
  const [automatic, setAutomatic] = useState(start.routing?.automatic === true)
  const [price, setPrice] = useState(String(start.routing?.hourlyUsd ?? ''))
  const hourlyUsd = price.trim() === '' ? undefined : Number(price)
  const suggest = t('Suggest this account automatically and ask before each order')
  const chosen = providers.find(({ id }) => id === provider)
  const notice = costNoticeText(chosen)
  const limits = {
    maxRunning: whole(running, 20),
    autoStopHours: whole(hours, 168),
    createsPerDay: whole(creates, 50),
  }
  const dollars = usd.trim() === '' ? undefined : Number(usd)
  const keyOk = account
    ? apiKey.trim() === '' || apiKey.trim().length >= 8
    : apiKey.trim().length >= 8
  const ready =
    chosen !== undefined &&
    (hourlyUsd === undefined ||
      (Number.isFinite(hourlyUsd) && hourlyUsd >= 0 && hourlyUsd <= 10000)) &&
    apiKey.trim().length <= 4096 &&
    label.trim() !== '' &&
    keyOk &&
    Object.values(limits).every((n) => n !== null) &&
    (dollars === undefined || (Number.isFinite(dollars) && dollars > 0))

  return (
    <form
      className="space-y-3 rounded-xl border border-line-control/60 bg-surface-sheet px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready) return
        onSubmit({
          provider,
          label: label.trim(),
          apiKey: apiKey.trim(),
          limits: {
            ...(automatic || start.routing || hourlyUsd !== undefined
              ? { routing: { ...start.routing, automatic, hourlyUsd } }
              : {}),
            maxRunning: limits.maxRunning!,
            autoStopHours: limits.autoStopHours!,
            createsPerDay: limits.createsPerDay!,
            sizes: sizes
              .split(',')
              .map((size) => size.trim())
              .filter(Boolean),
            ...(dollars === undefined ? {} : { usdPerDay: dollars }),
          },
        })
      }}
    >
      <p className="text-[13px] font-medium text-main">
        {account ? t('Change {name}', { name: account.label }) : t('Connect an account')}
      </p>
      <div className="flex flex-wrap gap-2">
        {!account && providers.length > 1 && (
          <AppSelect
            size="sm"
            ariaLabel={t('Provider')}
            value={provider}
            onValueChange={(next) => {
              if (next !== provider) {
                setApiKey('')
                setUsd('')
                setAutomatic(false)
                setPrice('')
                setProvider(next)
              }
            }}
            options={providers.map(({ id }) => ({ value: id, label: providerName(id) }))}
          />
        )}
        <input
          value={label}
          maxLength={100}
          aria-label={t('Name')}
          placeholder={t('Name, such as Team or Design')}
          onChange={(event) => setLabel(event.target.value)}
          className={clsx(inputClasses, 'min-w-[12rem] flex-1')}
        />
      </div>
      <input
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={apiKey}
        aria-label={t('API key')}
        placeholder={
          account
            ? t('New API key (leave empty to keep the current one)')
            : (credentialExamples.get(provider) ?? t('Paste the provider’s API key'))
        }
        onChange={(event) => setApiKey(event.target.value)}
        className={clsx(inputClasses, 'w-full font-mono')}
      />
      {notice && (
        <p className="plugin-notice text-[12.5px]" role="note">
          {notice}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <NumberField label={t('Running at once')} value={running} onChange={setRunning} />
        <NumberField label={t('New computers per day')} value={creates} onChange={setCreates} />
        <NumberField label={t('Turns off after (hours)')} value={hours} onChange={setHours} />
      </div>
      <label className="flex flex-col gap-1 text-[12.5px] text-secondary">
        {t('Sizes allowed')}
        <input
          value={sizes}
          placeholder={t('Separate with commas. Leave empty to allow any size.')}
          onChange={(event) => setSizes(event.target.value)}
          className={inputClasses}
        />
      </label>
      <div className="flex items-center gap-2 text-[12.5px] text-secondary">
        <Switch checked={automatic} label={suggest} onChange={setAutomatic} />
        <span>{suggest}</span>
      </div>
      <label className="flex flex-col gap-1 text-[12.5px] text-secondary">
        {t('Estimated USD per hour (optional)')}
        <input
          type="number"
          min={0}
          max={10000}
          step="any"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          className={inputClasses}
        />
      </label>
      {chosen?.usdCap && (
        <label className="flex flex-col gap-1 text-[12.5px] text-secondary">
          {t('Dollars per day (optional)')}
          <input
            type="number"
            min={0}
            step="0.01"
            value={usd}
            onChange={(event) => setUsd(event.target.value)}
            className={inputClasses}
          />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={!ready || busy}>
          {busy ? t('Checking…') : account ? t('Save') : t('Connect')}
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
            {t('Cancel')}
          </Button>
        )}
      </div>
      <p className="text-[12px] text-tertiary">
        {t('The key is kept encrypted on the server and never shown again in the app.')}
      </p>
    </form>
  )
}
