// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { ChevronDown, Cloud, Monitor } from 'lucide-react'

import { t } from '../../../i18n'
import { RuntimeUsageBar } from '../../../views/settings/RuntimeUsageBar'
import { fieldClass } from '../../ui/input-group'
import { MenuTrigger } from '../../ui/menu'
import { Tooltip } from '../../ui/tooltip'

import { AgentProviderIcon } from './icons'
import { selectedAgentName, selectedAgentReachability } from './runtimeControlSignOut'

import type { RuntimeControl } from './RuntimeSelector'

const AGENT_DOT = {
  ready: { color: 'bg-success', label: t('Computer online · runtime ready') },
  signIn: { color: 'bg-warning', label: t('Computer online · runtime needs sign-in') },
  offline: { color: 'bg-error', label: t('Computer offline') },
} as const

function status(control: RuntimeControl) {
  const reachability = selectedAgentReachability(control)

  return reachability ? AGENT_DOT[reachability] : null
}

function StatusDot({ dot }: { dot: ReturnType<typeof status> }) {
  return (
    dot && (
      <span
        role="img"
        aria-label={dot.label}
        className={`size-1.5 shrink-0 rounded-full ${dot.color}`}
      />
    )
  )
}

// A Bot's channel only reports the runtime. Changes still belong to Bot details.
export function ComposerRuntime({ control, open }: { control: RuntimeControl; open?: boolean }) {
  const selected = control.options?.find((item) => item.id === control.value?.id)
  const Computer = selected?.local?.box || selected?.kind === 'managed' ? Cloud : Monitor
  const dot = status(control)
  const description = [
    selectedAgentName(control),
    dot?.label,
    control.unavailable && t('Unavailable'),
  ]
    .filter(Boolean)
    .join(' · ')
  const className =
    'inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-secondary hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus'

  return (
    <Tooltip
      content={description}
      disabled={open}
      trigger={
        control.statusOnly ? (
          <span tabIndex={0} role="img" aria-label={description} className={className} />
        ) : (
          <MenuTrigger
            data-keep=""
            aria-label={t('Runtime: {label}', { label: description })}
            className={className}
          />
        )
      }
    >
      <Computer aria-hidden className="size-3.5 shrink-0" />
      <StatusDot dot={dot} />
    </Tooltip>
  )
}

export function RuntimeTrigger({
  value,
  options,
  quotas,
  unavailable,
  loading,
  asField,
  hero,
  inComposer,
  open,
  label,
  title,
}: RuntimeControl & {
  asField?: boolean
  hero: boolean
  inComposer?: boolean
  open: boolean
  label: string
  title: string
}) {
  const control = { value, options, unavailable }

  if (inComposer && value) return <ComposerRuntime control={control} open={open} />
  const size = hero ? 'h-8 px-2.5' : 'h-7 px-2'
  const classes = asField
    ? clsx(fieldClass, 'flex h-9 min-w-0 items-center gap-1.5 overflow-hidden')
    : clsx(
        size,
        'flex min-w-0 max-w-fit grow basis-24 items-center gap-1.5 overflow-hidden rounded-full text-[12px] text-secondary',
      )

  return (
    <MenuTrigger
      data-keep=""
      aria-label={t('Runtime: {label}', { label })}
      title={title}
      className={clsx(
        classes,
        'transition-colors',
        asField ? 'hover:border-line-focus' : 'hover:bg-state-hover hover:text-main',
      )}
    >
      <AgentProviderIcon
        provider={value?.provider}
        runtimeId={value?.id}
        className="h-3.5 w-3.5 shrink-0"
      />
      {loading && !value ? (
        <span
          aria-label={t('Loading runtime')}
          role="status"
          className="h-3 w-16 rounded bg-surface-muted animate-pulse motion-reduce:animate-none"
        />
      ) : (
        <span className={clsx('min-w-0 truncate', asField ? 'flex-1 text-left' : 'max-w-40')}>
          {label}
        </span>
      )}
      {value?.id && <RuntimeUsageBar quota={quotas?.get(value.id)} chip />}

      <StatusDot dot={status(control)} />
      {unavailable && <span className="shrink-0 text-status-warning">· {t('Unavailable')}</span>}
      <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
    </MenuTrigger>
  )
}
