import clsx from 'clsx'
import { Loader2 } from 'lucide-react'

import { t } from '../../i18n'
import { deskReadings } from '../../views/settings/boxMetricsPresentation'
import { AgentTile, LiveDot, NewAgentMenu } from '../../views/settings/BoxParts'
import { isConnectedAi } from '../cloud-customer/connected-ai'

import type { AgentDevice, LocalAgentProvider } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'
import type { MetricsStatus } from '../../views/settings/boxMetricsPresentation'
import type { ReactNode } from 'react'

export function ComputerName({ here, children }: { here: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <h3 className="min-w-0 max-w-full text-[15px] font-semibold leading-5 text-main [&_.truncate]:whitespace-normal [&_.truncate]:[overflow-wrap:anywhere]">
        {children}
      </h3>
      {here && (
        <span className="rounded-full bg-state-selected px-2 text-[11px] leading-5 text-secondary">
          {t('This computer')}
        </span>
      )}
    </div>
  )
}

export function ComputerStatus({
  live,
  restarting,
  children,
}: {
  live: boolean
  restarting: boolean
  children: ReactNode
}) {
  return (
    <span role="status" className="inline-flex items-center gap-1.5 font-semibold">
      {restarting ? (
        <Loader2 aria-hidden className="h-3 w-3 shrink-0 animate-spin" />
      ) : (
        live && <LiveDot />
      )}
      {children}
    </span>
  )
}

export function ComputerReadings({
  device,
  metricsStatus,
}: {
  device: AgentDevice
  metricsStatus?: MetricsStatus
}) {
  const readings = deskReadings(device.metrics, metricsStatus)
  const stale = readings.tone === 'stale'
  const received = new Date(device.metricsReceivedAt ?? '')
  const time = Number.isFinite(received.getTime())
    ? received.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null

  return (
    <div className="border-t border-line-control/60 bg-surface-sunken/40 px-4 py-3">
      {readings.tone === 'idle' ? (
        <p className="text-xs text-tertiary">{readings.status}</p>
      ) : (
        <>
          {stale && (
            <p className="mb-2 text-xs text-warning">
              {time
                ? t('{status} from {time}', { status: readings.status, time })
                : readings.status}
            </p>
          )}
          <div
            role="group"
            aria-label={t('Resource usage')}
            className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-x-6 gap-y-3"
          >
            {readings.gauges.map(({ label, percent, value, detail }) => {
              const level = Math.min(100, percent ?? 0)
              const fill = level >= 85 ? 'bg-warning' : 'bg-action-primary'

              return (
                <div key={label} className="grid content-start gap-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
                    <span className="text-secondary">{label}</span>
                    <span className="font-semibold tabular-nums text-main">{value}</span>
                  </div>
                  <div
                    role="meter"
                    aria-label={label}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={level}
                    aria-valuetext={detail ? `${value} · ${detail}` : value}
                    className="h-1.5 overflow-hidden rounded-full bg-line-control"
                  >
                    <div
                      className={clsx(
                        'h-full origin-left rounded-full motion-safe:transition-transform',
                        stale ? 'bg-[rgb(var(--color-text-tertiary))]' : fill,
                      )}
                      style={{ transform: `scaleX(${String(level / 100)})` }}
                    />
                  </div>
                  {detail && <p className="text-xs tabular-nums text-tertiary">{detail}</p>}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

export function ComputerRuntimes({
  device,
  agents,
  starting,
  away,
  dim,
  busy,
  here,
  onSelect,
  onAdd,
  canAdd,
  ask,
}: {
  device: AgentDevice
  agents: RuntimeInstance[]
  starting: boolean
  away: boolean
  dim: boolean
  busy: boolean
  /** This is the computer the app runs on. */
  here: boolean
  onSelect: (runtimeId: string) => void
  onAdd: (provider: LocalAgentProvider) => void
  canAdd: boolean
  ask?: string
}) {
  if (away) return null
  if (starting)
    return (
      <p className="border-t border-line-control/60 px-4 py-3 text-xs text-tertiary">
        {t('Starting runtimes…')}
      </p>
    )
  // A bought computer's OpenCode is listed once a person connects it, so they can remove it too.
  const visible = agents.filter(
    (agent) =>
      agent.provider !== 'opencode' || (device.box?.provider === 'stock' && isConnectedAi(agent)),
  )

  if (visible.length === 0 && (dim || (!canAdd && !ask))) return null

  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2 border-t border-line-control/60 px-4 py-3">
      <span className="text-xs font-semibold text-secondary">{t('Runtimes')}</span>
      <ul
        aria-label={t('Runtimes')}
        className={clsx('flex min-w-0 flex-wrap items-center gap-2', dim && 'opacity-50')}
      >
        {visible.map((agent) => (
          <AgentTile key={agent.id} agent={agent} onSelect={() => onSelect(agent.id)} />
        ))}
        {!dim && canAdd && (
          <li className="min-w-0 max-w-full">
            <NewAgentMenu device={device} agents={agents} busy={busy} here={here} onAdd={onAdd} />
          </li>
        )}
        {!dim && ask && <li className="break-words text-xs text-tertiary">{ask}</li>}
      </ul>
    </div>
  )
}
