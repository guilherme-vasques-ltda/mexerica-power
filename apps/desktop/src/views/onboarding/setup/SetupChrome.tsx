import clsx from 'clsx'

import { t } from '../../../i18n'

import type { LocalAgentStatus } from './agentSetup'

const PILL: Record<LocalAgentStatus, { label: string; className: string }> = {
  unavailable: { label: t('Unavailable'), className: 'bg-surface-sunken text-tertiary' },
  ready: { label: t('Ready'), className: 'bg-success/15 text-success' },
  'signed-out': { label: t('Not signed in'), className: 'bg-warning/15 text-warning' },
  missing: { label: t('Not installed'), className: 'bg-surface-sunken text-tertiary' },
  found: { label: t('Installed'), className: 'bg-surface-sunken text-secondary' },
  checking: { label: t('Checking…'), className: 'bg-surface-sunken text-tertiary' },
}

export function StatusPill({ status }: { status: LocalAgentStatus }) {
  const pill = PILL[status]

  return (
    <span
      className={clsx(
        'shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-medium',
        pill.className,
      )}
    >
      {pill.label}
    </span>
  )
}
