import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { useLocalDiagnostics } from '../../hooks/useLocalDiagnostics'
import { t } from '../../i18n'

import { LocalProcessActions } from './LocalProcessActions'

import type {
  LocalListener,
  LocalPortsSnapshot,
} from '../../../shared/types/local-diagnostics-types'

const REFRESH_MS = 10_000

function ListenerRow({ row, refresh }: { row: LocalListener; refresh: () => void }) {
  const address = row.family === 'ipv6' && row.address !== '*' ? `[${row.address}]` : row.address
  const name = row.name ?? t('Unknown process')

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
      <div className="min-w-0">
        <div className="break-all font-mono text-xs text-main">
          {t('{address}:{port}', { address, port: row.port })}
        </div>
        <div className="mt-0.5 break-words text-xs text-tertiary">
          {row.pid === null ? name : t('{name} (PID {pid})', { name, pid: row.pid })}
        </div>
        <div className="mt-0.5 text-xs text-tertiary">
          {row.ownership === 'managed' && t('Started by the app')}
          {row.ownership === 'external' && t('This process was started outside the app.')}
          {row.ownership === 'unknown' && t('Process ownership unknown')}
        </div>
        {row.terminalId && (
          <div className="mt-0.5 break-all text-xs text-tertiary">
            {t('Terminal {id}', { id: row.terminalId })}
          </div>
        )}
      </div>
      <LocalProcessActions process={{ ...row, canPause: false }} onStopped={refresh} />
    </li>
  )
}

export function LocalPortsPanel({ focusPort }: { focusPort?: number }) {
  const [snapshot, setSnapshot] = useState<LocalPortsSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const request = useRef(0)
  const conflict = useLocalDiagnostics()?.conflict?.detectedAt
  const refresh = useCallback(async (fresh = false) => {
    const sequence = ++request.current

    setLoading(true)
    try {
      const next = await api.localDiagnosticsListPorts(fresh)

      if (sequence !== request.current) return
      setSnapshot((previous) => (previous && next.revision < previous.revision ? previous : next))
      setFailed(false)
    } catch {
      if (sequence === request.current) setFailed(true)
    } finally {
      if (sequence === request.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let closed = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      await refresh()
      if (!closed) timer = setTimeout(() => void poll(), REFRESH_MS)
    }

    void poll()

    return () => {
      closed = true
      request.current++
      clearTimeout(timer)
    }
  }, [refresh, conflict])

  const rows = (snapshot?.listeners ?? []).filter(
    (row) => focusPort === undefined || row.port === focusPort,
  )
  const unavailable = failed || snapshot?.status === 'unavailable'

  return (
    <section
      className="space-y-2 rounded-lg border border-line-control/70 bg-surface p-3"
      aria-label={t('Local ports')}
      aria-busy={loading}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[13px] font-medium text-main">
          {focusPort === undefined
            ? t('Local ports')
            : t('Listeners on port {port}', { port: focusPort })}
        </h3>
        <Button size="sm" variant="ghost" disabled={loading} onClick={() => void refresh(true)}>
          {t('Refresh')}
        </Button>
      </div>
      {!snapshot && loading && (
        <p role="status" className="text-xs text-tertiary">
          {t('Loading local ports…')}
        </p>
      )}
      {unavailable && (
        <p role="status" className="text-xs text-tertiary">
          {t('Could not inspect local ports')}
        </p>
      )}
      {!unavailable && snapshot?.status === 'partial' && (
        <p role="status" className="text-xs text-tertiary">
          {t('Some local listeners or process details may be missing.')}
        </p>
      )}
      {!unavailable && !loading && snapshot && !rows.length && (
        <p role="status" className="text-xs text-tertiary">
          {t('No TCP listeners found')}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="max-h-72 divide-y divide-line-control overflow-auto rounded border border-line-control">
          {rows.map((row, index) => (
            <ListenerRow
              key={JSON.stringify([row.address, row.port, row.family, row.pid, index])}
              row={unavailable ? { ...row, canTerminate: false, processId: undefined } : row}
              refresh={() => void refresh(true)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
