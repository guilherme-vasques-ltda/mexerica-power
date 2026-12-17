import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'

import type { CommandRecord } from './contract'

export function CommandRows({ rows, stop }: { rows: CommandRecord[]; stop: (id: string) => void }) {
  if (!rows.length) return null

  return (
    <details open className="my-3 rounded-lg border border-line-control p-3 text-xs">
      <summary className="cursor-pointer font-medium text-main">
        {t('Terminal')} · {t('This computer')}
      </summary>
      <ol className="mt-2 divide-y divide-line-control">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-col gap-1 py-2">
            <div className="flex items-center justify-between gap-2 text-secondary">
              <time dateTime={new Date(row.time).toISOString()}>
                {new Date(row.time).toLocaleString(locale)}
              </time>
              {row.state === 'running' ? (
                <Button variant="secondary" size="sm" type="button" onClick={() => stop(row.id)}>
                  {t('Stop')}
                </Button>
              ) : row.state === 'completed' ? (
                <span>
                  {t('Status')}: {row.exitCode}
                </span>
              ) : (
                <span>{t('Stopped')}</span>
              )}
            </div>
            <bdi dir="ltr" translate="no" className="break-all text-tertiary">
              {row.root}
            </bdi>
            <code
              dir="ltr"
              translate="no"
              className="select-text whitespace-pre-wrap break-all text-main"
            >
              {row.command}
            </code>
          </li>
        ))}
      </ol>
    </details>
  )
}

export function CommandHistory({ team, chat }: { team: string; chat: string }) {
  const [rows, setRows] = useState<CommandRecord[]>([])

  useEffect(() => {
    let revision = 0
    let timer: number | undefined

    async function read() {
      const local = ++revision

      window.clearTimeout(timer)
      const history = await window.api.engineHistory?.(team, chat).catch(() => null)

      if (revision !== local) return
      setRows(history ?? [])
      if (history?.length) timer = window.setTimeout(() => void read(), 60000)
    }

    const unsubscribe = window.api.onEngineHistoryChanged?.(() => void read())

    void read()

    return () => {
      revision++
      unsubscribe?.()
      window.clearTimeout(timer)
    }
  }, [team, chat])

  return (
    <CommandRows
      rows={rows}
      stop={(id) => void window.api.engineStop(team, chat, id).catch(() => false)}
    />
  )
}
