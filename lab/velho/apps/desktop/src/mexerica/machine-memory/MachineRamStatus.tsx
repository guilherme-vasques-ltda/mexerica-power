// MEP-997: "RAM 63%" in the chat footer, for the machine the chat's Bot runs on. Hovering says
// what is used and by what; clicking opens the machine's CPU, memory and disk.
import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { MemoryStick } from 'lucide-react'
import { useState } from 'react'

import { Tooltip } from '../../components/ui/tooltip'
import { locale, t } from '../../i18n'
import { BergaMenuEntry } from '../berga/screen/menuEntries'
import { deskReadings } from '../../views/settings/boxMetricsPresentation'
import { MetricChart } from '../../views/settings/MetricChart'

import { MACHINE_MEMORY_POLL_MS } from './memoryPace'
import { useReadingHistory } from './useMachineMemory'
import { bytesLabel, RAM_TONE_CLASS, ramTone, sessionLabel } from './presentation'

import type { AgentDevice } from '../../api/device-types'
import type { MachineMemory } from './presentation'
import type { RefObject } from 'react'

const time = new Intl.DateTimeFormat(locale, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
const percentText = (value: number) => `${String(Math.round(value))}%`

function usedText(memory: MachineMemory) {
  return memory.used !== null && memory.total !== null
    ? t('{used} of {total} in use', {
        used: bytesLabel(memory.used),
        total: bytesLabel(memory.total),
      })
    : null
}

function limitText(memory: MachineMemory) {
  return memory.limit.enabled
    ? t('New sessions wait above {limit}%', { limit: String(memory.limit.percent) })
    : t('No limit for new sessions')
}

function Sessions({ memory }: { memory: MachineMemory }) {
  if (memory.sessions.length === 0) return null

  return (
    <span className="flex flex-col gap-0.5">
      <span className="text-tertiary">{t('Using the most')}</span>
      {memory.sessions.slice(0, 3).map((session) => (
        <span key={session.label} className="flex justify-between gap-3">
          <span className="truncate">{sessionLabel(session.label)}</span>
          <span className="font-mono">{bytesLabel(session.bytes)}</span>
        </span>
      ))}
    </span>
  )
}

function MachinePopup({ memory, device }: { memory: MachineMemory; device: AgentDevice }) {
  const history = useReadingHistory(memory.deviceId)
  const readings = deskReadings(device.metrics, device.metricsStatus)
  const disk = readings.gauges[2]

  return (
    <div className="flex flex-col gap-3 p-3 text-[12px]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Popover.Title className="m-0 truncate text-[13px] font-medium text-main">
            {memory.name}
          </Popover.Title>
          <div className="text-tertiary">
            {readings.status} ·{' '}
            {t('Updates every {seconds} s', { seconds: String(MACHINE_MEMORY_POLL_MS / 1000) })}
          </div>
        </div>
        <span
          className={clsx(
            'font-mono text-[13px]',
            RAM_TONE_CLASS[ramTone(memory.percent ?? 0, memory.limit)],
          )}
        >
          {t('RAM {percent}%', { percent: String(memory.percent ?? '—') })}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <MetricChart
          title="CPU"
          data={history.map((point) => ({ at: point.at, value: point.cpu }))}
          format={percentText}
          timeLabel={(at) => time.format(at)}
          max={100}
        />
        <MetricChart
          title={t('Memory')}
          data={history.map((point) => ({ at: point.at, value: point.memory }))}
          format={percentText}
          timeLabel={(at) => time.format(at)}
          max={100}
        />
      </div>
      {disk && disk.percent !== null && (
        <div>
          <div className="flex justify-between text-[11px]">
            <span className="text-tertiary">{disk.label}</span>
            <span className="font-mono text-main">
              {disk.value}
              {disk.detail && <span className="text-tertiary"> · {disk.detail}</span>}
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-state-hover">
            <div
              className="h-full rounded-full bg-[rgb(var(--color-data-1))]"
              style={{ width: `${String(disk.percent)}%` }}
            />
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1 border-t border-line-control/60 pt-2 text-secondary">
        {usedText(memory) && <span>{usedText(memory)}</span>}
        <span className={memory.blocked ? 'text-error' : undefined}>{limitText(memory)}</span>
        <Sessions memory={memory} />
      </div>
    </div>
  )
}

export function MachineRamStatus({
  memory,
  device,
  reload,
  menuAnchor,
}: {
  memory: MachineMemory | null
  device: AgentDevice | undefined
  reload: () => void
  /** Berga's new screen: a row of the AI menu opens the panel on that menu's button. */
  menuAnchor?: RefObject<HTMLElement | null>
}) {
  const [open, setOpen] = useState(false)

  if (!memory || !device || memory.percent === null) return null
  const tone = ramTone(memory.percent, memory.limit)
  const label = t('RAM {percent}%', { percent: String(memory.percent) })

  const change = (next: boolean) => {
    setOpen(next)
    if (next) reload()
  }
  const chip = menuAnchor ? (
    <BergaMenuEntry
      id="memory"
      label={label}
      hint={memory.blocked ? `${memory.name} · ${limitText(memory)}` : memory.name}
      className={RAM_TONE_CLASS[tone]}
      icon={<MemoryStick aria-hidden className="size-3.5" strokeWidth={1.8} />}
      onSelect={() => change(true)}
    />
  ) : null

  return (
    // The next read may be half a minute away: opening the charts reads now, and often from then on.
    <Popover.Root open={open} onOpenChange={change}>
      {chip ?? (
        <Tooltip
          align="end"
          trigger={
            <Popover.Trigger
              aria-label={`${label} · ${memory.name}`}
              className={clsx(
                'ml-auto inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 font-mono text-[11px] hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus data-[popup-open]:bg-state-selected',
                RAM_TONE_CLASS[tone],
              )}
            />
          }
          content={
            <span className="flex min-w-44 flex-col gap-1">
              <span className="font-medium">{memory.name}</span>
              {usedText(memory) && <span>{usedText(memory)}</span>}
              <span>{limitText(memory)}</span>
              <Sessions memory={memory} />
            </span>
          }
        >
          <MemoryStick aria-hidden className="size-3.5" strokeWidth={1.8} />
          <span>{label}</span>
        </Tooltip>
      )}
      <Popover.Portal>
        <Popover.Positioner
          anchor={menuAnchor}
          side="top"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="z-floating"
        >
          <Popover.Popup
            finalFocus={menuAnchor}
            className="w-[340px] rounded-xl border border-line-control/60 bg-surface-raised shadow-[shadow:var(--surface-shadow)] outline-none"
          >
            <MachinePopup memory={memory} device={device} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
