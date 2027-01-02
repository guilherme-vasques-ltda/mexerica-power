import { Activity } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { useLocalDiagnostics } from '../../hooks/useLocalDiagnostics'
import { t } from '../../i18n'

import { LocalPortsPanel } from './LocalPortsPanel'
import { LocalProcessActions } from './LocalProcessActions'

import type { LocalDiagnosticsState } from '../../../shared/types/local-diagnostics-types'

const SHOW_NOTICE = 'mexerica:local-diagnostics'

function noticeKey(state: LocalDiagnosticsState | null) {
  if (!state) return ''
  const { pressure, paused, conflict } = state

  if (pressure.thermalNotice === null && !pressure.cpu.length && !paused.length && !conflict)
    return ''

  return JSON.stringify([
    pressure.thermalNotice === null ? null : [pressure.thermal, pressure.thermalNotice],
    pressure.cpu.map((cpu) => [cpu.key, cpu.notice]),
    paused.map((process) => process.processId),
    conflict?.detectedAt,
  ])
}

export function LocalDiagnosticsIndicator() {
  const state = useLocalDiagnostics()

  if (!noticeKey(state)) return null

  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className="titlebar-no-drag"
      title={t('Local diagnostics')}
      aria-label={t('Local diagnostics')}
      onClick={() => window.dispatchEvent(new Event(SHOW_NOTICE))}
    >
      <Activity className="h-4 w-4 text-warning" aria-hidden="true" />
    </Button>
  )
}

function thermalText(state: LocalDiagnosticsState['pressure']) {
  if (state.thermalNotice === null) return ''
  if (state.thermal === 'critical') return t('Your computer is critically hot')

  return t('Your computer is getting hot')
}

function conflictText(conflict: LocalDiagnosticsState['conflict']) {
  if (!conflict) return ''
  if (conflict.port === undefined) return t('A local TCP address is already in use')

  return t('Port {port} is already in use', { port: conflict.port })
}

export function LocalPressureNotice({ active = true }: { active?: boolean }) {
  const state = useLocalDiagnostics()
  const key = noticeKey(state)
  const [dismissed, setDismissed] = useState('')
  const [ports, setPorts] = useState<{ port?: number } | null>(null)

  useEffect(() => {
    const show = () => setDismissed('')

    window.addEventListener(SHOW_NOTICE, show)

    return () => window.removeEventListener(SHOW_NOTICE, show)
  }, [])

  const visible = active && state && key && key !== dismissed
  const thermal = state && thermalText(state.pressure)
  const conflict = state && conflictText(state.conflict)
  const pausedIds = new Set(state?.paused.map(({ processId }) => processId))

  return (
    <>
      <div className="sr-only" aria-live="polite">
        {visible &&
          [
            thermal,
            state.pressure.cpu.length && t('High CPU usage'),
            conflict,
            state.paused.length && t('Paused processes'),
          ]
            .filter(Boolean)
            .join(' ')}
      </div>
      <div className="pointer-events-none fixed bottom-4 right-4 z-40 max-w-[calc(100vw-2rem)]">
        {visible && (
          <section
            aria-label={t('Local diagnostics')}
            className="pointer-events-auto w-80 max-w-full space-y-3 rounded-lg border border-line-control bg-surface p-3 shadow-lg"
          >
            <div className="space-y-2">
              {thermal && <p className="text-sm font-medium text-main">{thermal}</p>}
              {state.pressure.cpu.length > 0 && (
                <p className="text-sm font-medium text-main">{t('High CPU usage')}</p>
              )}
              {conflict && <p className="text-sm font-medium text-main">{conflict}</p>}
              {state.paused.length > 0 && (
                <p className="text-sm font-medium text-main">{t('Paused processes')}</p>
              )}
            </div>
            <ul className="max-h-48 space-y-2 overflow-auto">
              {state.paused.map((process) => (
                <li key={process.processId}>
                  <p className="truncate text-xs text-tertiary">
                    {process.name ?? t('Unknown process')}
                  </p>
                  <LocalProcessActions process={process} paused />
                </li>
              ))}
              {state.pressure.cpu.map((process) => (
                <li key={process.key}>
                  <p className="truncate text-xs text-tertiary">
                    {t('{name} · {cpu}% of one CPU core', {
                      name: process.name ?? t('Unknown process'),
                      cpu: process.cpu,
                    })}
                  </p>
                  {!pausedIds.has(process.processId ?? '') && (
                    <LocalProcessActions key={process.processId} process={process} />
                  )}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-end gap-1">
              {state.conflict && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setPorts({ port: state.conflict?.port })}
                >
                  {t('View local ports')}
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setDismissed(key)}>
                {t('Dismiss')}
              </Button>
            </div>
          </section>
        )}
      </div>
      {active && ports && (
        <Modal
          open
          title={t('Local ports')}
          onClose={() => setPorts(null)}
          footer={
            ports.port !== undefined && (
              <div className="px-4 py-2">
                <Button size="sm" variant="ghost" onClick={() => setPorts({})}>
                  {t('Show all ports')}
                </Button>
              </div>
            )
          }
        >
          <div className="p-4">
            <LocalPortsPanel focusPort={ports.port} />
          </div>
        </Modal>
      )}
    </>
  )
}
