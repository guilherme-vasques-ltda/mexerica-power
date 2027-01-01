// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Gauge } from 'lucide-react'

import { useLocalRuntimeState } from '../../../hooks/useLocalRuntimeState'
import { t } from '../../../i18n'
import { cliOnComputer } from '../../../lib/accountLabel'
import {
  mostConstrainedWindow,
  quotaLeftPercent,
  quotaRows,
  quotaWindowLine,
  quotaWindowTone,
} from '../../../lib/runtimeQuota'
import { BergaMenuEntry } from '../../../mexerica/berga/screen/menuEntries'
import { useConnectAiCard } from '../../../mexerica/connect-ai/state'
import { agentProvider } from '../../../types/runtime'
import { QUOTA_LABEL_CLASS } from '../../../views/settings/runtimePresentation'
import { Tooltip } from '../../ui/tooltip'

import { FREE_CREDIT_WINDOW } from './creditNotice'
import { customProviderHost } from './customProviderHost'

import type { LocalRuntimeState } from '../../../api/device-types'
import type { RuntimeInstance, RuntimeQuota } from '../../../types/runtime'
import type { ModelControl } from './ModelSelector'
import type { RuntimeControl } from './RuntimeSelector'

// Some subscription endpoints report the allowance without a tier. Match only
// the window IDs produced by those normalizers, never generic usage or a balance.
const allowances: Partial<Record<RuntimeQuota['provider'], string[]>> = {
  'claude-code': ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet'],
  pi: ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet'],
  cursor: ['period'],
  grok: ['period'],
  dsh: ['rolling', 'weekly', 'monthly'],
}

function activeQuota(control: RuntimeControl, picker?: ModelControl) {
  const { value, quotas } = control
  const quota = value?.id && quotas?.get(value.id)

  if (!quota || !quota.available || quota.offline || control.unavailable) return
  if (
    quota.runtimeId !== value.id ||
    quota.provider !== value.provider ||
    value.status === 'disabled'
  )
    return
  if (picker?.runtimeId && picker.runtimeId !== value.id) return

  return quota
}

// OpenCode Go and API models can coexist on one runtime.
function onGoModel(control: RuntimeControl, picker?: ModelControl) {
  const option = picker?.data?.options.find((item) => item.kind === 'model')
  const model =
    picker?.queued?.find((item) => item.configId === option?.id)?.value ??
    option?.currentValue ??
    control.model

  return model?.startsWith('opencode-go/')
}

function validWindow(window: RuntimeQuota['windows'][number]) {
  return (
    window.id !== FREE_CREDIT_WINDOW &&
    window.remainingUsd === undefined &&
    window.limitUsd === undefined &&
    Number.isFinite(window.usedPercent) &&
    window.usedPercent >= 0 &&
    window.usedPercent <= 100
  )
}

function planQuota(control: RuntimeControl, picker?: ModelControl) {
  const quota = activeQuota(control, picker)

  if (!quota) return
  const plan = quota.plan?.trim()

  if (
    plan &&
    /^(?:api.*|pay[ _-]?as[ _-]?you[ _-]?go|payg|credits?|unknown|none|metered)$/iu.test(plan)
  )
    return
  if (quota.provider === 'opencode' && (plan !== 'go' || !onGoModel(control, picker))) return
  const windows = quota.windows.filter(
    (window) =>
      validWindow(window) && (Boolean(plan) || allowances[quota.provider]?.includes(window.id)),
  )

  return windows.length ? { ...quota, plan, windows } : undefined
}

function availableAccount(
  runtime: RuntimeInstance,
  quota: RuntimeQuota,
  local: LocalRuntimeState | null,
) {
  // Do not briefly expose a cached allowance before this computer reports its login.
  if (runtime.local && !local) return false

  if (runtime.provider !== quota.provider || runtime.status !== 'active') return false
  if (runtime.local?.signedIn === false || runtime.local?.signInEnded) return false
  const cli = cliOnComputer(local, runtime)

  return !cli?.apiKey && !cli?.customProvider && cli?.loggedIn !== false
}

function usePlanQuota(control: RuntimeControl, picker?: ModelControl) {
  const local = useLocalRuntimeState()
  const card = useConnectAiCard(control.value?.id)
  const quota = planQuota(control, picker)

  if (!quota || card || customProviderHost(local, quota.runtimeId)) return
  const runtime = control.options?.find((item) => item.id === quota.runtimeId)

  if (!runtime || !availableAccount(runtime, quota, local)) return

  return quota
}

export function ComposerPlan({
  control,
  picker,
  open,
  onOpen,
  inMenu,
}: {
  control: RuntimeControl
  picker?: ModelControl
  open: boolean
  onOpen: () => void
  /** Berga's new screen: a row of the AI menu instead of a meter in the box. */
  inMenu?: boolean
}) {
  const quota = usePlanQuota(control, picker)

  if (!quota) return null
  const rows = quotaRows(quota)
  const tightest = mostConstrainedWindow(quota)

  if (!tightest) return null

  const left = quotaLeftPercent(tightest)
  const filled = left === 0 ? 0 : Math.max(1, Math.round((left * 8) / 100))
  const name = [t('Plan'), agentProvider(quota.provider).label, quota.plan]
    .filter(Boolean)
    .join(' · ')
  const now = new Date()
  const lines = quota.windows.map((window) => {
    const label = rows.find((row) => row.window === window)?.name ?? window.label

    return quotaWindowLine({ ...window, label }, now)
  })
  const label = [name, ...lines].join(' · ')
  const classes = clsx(
    'inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 tabular-nums hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus',
    QUOTA_LABEL_CLASS[quotaWindowTone(tightest)],
  )

  if (inMenu)
    return (
      <BergaMenuEntry
        id="plan"
        label={t('{percent}% left', { percent: left })}
        hint={[name, ...lines].join('\n')}
        className={QUOTA_LABEL_CLASS[quotaWindowTone(tightest)]}
        icon={<Gauge aria-hidden className="size-3.5" />}
        onSelect={control.statusOnly ? undefined : onOpen}
      />
    )

  return (
    <Tooltip
      disabled={open}
      content={
        <span className="flex flex-col gap-0.5">
          <strong className="font-semibold text-main">{name}</strong>
          {lines.map((line, index) => (
            <span key={quota.windows[index].id}>{line}</span>
          ))}
        </span>
      }
      trigger={
        control.statusOnly ? (
          <span tabIndex={0} role="img" className={classes} aria-label={label} />
        ) : (
          <button
            type="button"
            className={classes}
            aria-label={label}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={onOpen}
          />
        )
      }
    >
      <span
        role="meter"
        aria-label={t('Usage remaining')}
        aria-valuenow={left}
        aria-valuemin={0}
        aria-valuemax={100}
        className="flex gap-px"
      >
        {Array.from({ length: 8 }, (_, index) => (
          <span
            key={index}
            className={clsx(
              'h-2.5 w-[3px] rounded-full bg-current',
              index >= filled && 'opacity-25',
            )}
          />
        ))}
      </span>
      <span className="hidden @[400px]:inline">{t('{percent}% left', { percent: left })}</span>
      <span className="@[400px]:hidden">{String(left)}%</span>
    </Tooltip>
  )
}
