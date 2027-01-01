// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Check, CircleAlert, CircleDashed, Loader2, X } from 'lucide-react'

import { t } from '../../i18n'

import type { CapabilitySummary, Fact, Level } from './modelCapabilities'

const ICONS: Record<Level, typeof Check> = {
  yes: Check,
  limited: CircleAlert,
  no: X,
  unverified: CircleDashed,
  checking: Loader2,
}
const TONES: Record<Level, string> = {
  yes: 'text-success',
  limited: 'text-warning',
  no: 'text-error',
  unverified: 'text-tertiary',
  checking: 'text-secondary',
}

function levelText(level: Level) {
  switch (level) {
    case 'yes':
      return t('Confirmed|capability')
    case 'limited':
      return t('Limited|capability')
    case 'no':
      return t('Not available')
    case 'unverified':
      return t('Not verified')
    case 'checking':
      return t('Checking…')
  }
}

function connectedText(reason: string) {
  switch (reason) {
    case 'key-accepted':
      return t('The key was accepted.')
    case 'key-restricted':
      return t('The key was accepted with limited permissions. Some features may not work.')
    case 'key-refused':
      return t('The key was not accepted.')
    case 'key-public':
      return t('This provider lists models to anyone, so the key could not be confirmed.')
    default:
      return t('Test the key to confirm it.')
  }
}

function modelText(reason: string, model: string) {
  switch (reason) {
    case 'listed':
      return t('{model} is on the provider’s list.', { model })
    case 'retired':
      return t('The provider retired {model}. Choose another model.', { model })
    case 'list-restricted':
      return t('This key cannot list models, so {model} was not confirmed.', { model })
    case 'not-listed':
      return t('{model} is not on the provider’s list.', { model })
    case 'no-model':
      return t('No model chosen yet.')
    default:
      return t('Fetch models to confirm the model.')
  }
}

function toolsText(reason: string) {
  switch (reason) {
    case 'proven':
      return t('The model requested the test tool.')
    case 'proven-no-reasoning':
      return t('The model requested the test tool with reasoning turned off.')
    case 'route':
      return t(
        'On this connection the model answers in text but cannot use tools, so your Bots cannot act with it.',
      )
    case 'retired':
      return t('The model was retired.')
    case 'key-refused':
      return t('Only after the key is accepted.')
    case 'inconclusive':
      return t('This test could not confirm whether the model can use tools.')
    case 'tools-restricted':
      return t(
        'The key was accepted, but its permissions do not allow this model. Allow it in the key settings and test again.',
      )
    case 'no-reasoning':
      return t('On this connection the model works only with reasoning turned off.')
    default:
      return t('Not tested. The test is optional and the provider may charge for it.')
  }
}

function Row({ label, fact, text }: { label: string; fact: Fact; text: string }) {
  const Icon = ICONS[fact.level]

  return (
    <li className="flex items-start gap-2 py-1.5">
      <Icon
        aria-hidden
        className={clsx(
          'mt-0.5 h-3.5 w-3.5 shrink-0',
          TONES[fact.level],
          fact.level === 'checking' && 'animate-spin',
        )}
      />
      <span className="min-w-0 text-xs leading-5">
        <span className="font-medium text-main">{label}</span>
        <span className={clsx('ml-1.5', TONES[fact.level])}>{levelText(fact.level)}</span>
        <span className="block text-secondary">{text}</span>
      </span>
    </li>
  )
}

/** Connected, model available and tools proven, each said apart and never assumed. */
export function ConnectionCapabilities({
  summary,
  model,
}: {
  summary: CapabilitySummary
  model: string
}) {
  return (
    <section
      aria-label={t('What this connection can do')}
      className="rounded-lg border border-line-control px-3 py-1.5"
    >
      <ul aria-live="polite" className="divide-y divide-line-control">
        <Row
          label={t('Connected')}
          fact={summary.connected}
          text={connectedText(summary.connected.reason)}
        />
        <Row
          label={t('Model available')}
          fact={summary.model}
          text={modelText(summary.model.reason, model)}
        />
        <Row label={t('Tools')} fact={summary.tools} text={toolsText(summary.tools.reason)} />
      </ul>
    </section>
  )
}
