import { Search } from 'lucide-react'
import { useState } from 'react'

import { RESOURCE_MONITOR_BATCH } from '../../../shared/mexerica/resource-monitor'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { locale, t } from '../../i18n'
import { useWorkUsageOffered } from '../work-usage/queries'
import { WorkUsageSection } from '../work-usage/WorkUsageSection'

import { shownRows } from './model'
import { ResourceTable } from './ResourceTable'
import { useMonitorOffer, useResourceMonitor } from './useResourceMonitor'

import type { ResourceAction } from '../../../shared/mexerica/resource-monitor'
import type { ResourceMetric } from './model'

const counts = new Intl.NumberFormat(locale)

export function ResourceMonitorPage({ team, user }: { team: string; user: string }) {
  const offer = useMonitorOffer(user)
  const workUsage = useWorkUsageOffered(team, user)
  let body = <MonitorLoading />

  if (offer.data === true) body = <Monitor key={`${user}:${team}`} team={team} />
  else if (!offer.isPending)
    body = (
      <p role="status" className="text-secondary">
        {t('Task usage is unavailable on this computer.')}
      </p>
    )

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-surface-sheet px-6 py-8">
      <section className="mx-auto max-w-3xl space-y-6">
        <header className="space-y-2">
          <h1 className="text-[22px] font-semibold text-primary">{t('Bot resource use')}</h1>
          <p className="max-w-prose text-secondary">
            {t('See how much processor and memory tasks started by Mexerica use on this computer.')}
          </p>
        </header>
        {body}
        {workUsage && <WorkUsageSection key={`${user}:${team}`} teamId={team} userId={user} />}
      </section>
    </div>
  )
}

function Monitor({ team }: { team: string }) {
  const tab = useWorkspaceTab()
  const [refresh, setRefresh] = useState(0)
  const { rows, failed } = useResourceMonitor(team, !tab.tabId || tab.isActive, refresh)
  const chats = useAgentSessions(team).data ?? []
  const [search, setSearch] = useState('')
  const [metric, setMetric] = useState<ResourceMetric>('memory')
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const byId = new Map(chats.map((chat) => [chat.sessionId, chat]))
  const named = (rows ?? []).map((row) => {
    const chat = byId.get(row.chat)
    const bot = chat?.parentSessionId ? byId.get(chat.parentSessionId) : undefined
    const name = chat?.title.trim()

    return { ...row, name: name || t('Task'), bot: bot?.title ?? null }
  })
  const shown = shownRows(named, search, metric, locale)
  const liveSelection = selected.filter((id) => shown.some((row) => row.id === id))
  const reload = () => setRefresh((key) => key + 1)

  async function act(action: ResourceAction) {
    setBusy(true)
    try {
      const result = await window.api.resourceMonitorAct(team, action, liveSelection)

      if (result === 'cancelled') return
      setSelected([])
      if (result === 'unavailable') toast.error(t('Task usage is unavailable on this computer.'))
      else if (result.failed) toast.error(t('Some selected tasks could not be stopped.'))
      else toast.success(t('Done'))
    } catch {
      toast.error(t('Some selected tasks could not be stopped.'))
    } finally {
      reload()
      setBusy(false)
    }
  }

  if (failed || rows === null)
    return (
      <div className="space-y-3">
        <p role="status" className="text-secondary">
          {failed
            ? t('Could not read task usage')
            : t('Task usage is unavailable on this computer.')}
        </p>
        <Button variant="secondary" size="sm" onClick={reload}>
          {t('Try again')}
        </Button>
      </div>
    )
  if (!rows) return <MonitorLoading />

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <InputGroup className="flex h-8 w-64 max-w-full items-center gap-2 rounded-md border border-line-control bg-surface-sunken px-2">
          <Search className="size-4 text-tertiary" aria-hidden />
          <InputGroupInput
            type="search"
            aria-label={t('Search')}
            placeholder={t('Search')}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setSelected([])
            }}
          />
        </InputGroup>
        <div className="flex flex-wrap items-center gap-3">
          <span role="status" className="text-[12px] text-secondary">
            {t('{count} selected', { count: counts.format(liveSelection.length) })}
          </span>
          <Button
            size="sm"
            disabled={!liveSelection.length || busy}
            onClick={() => void act('stop')}
          >
            {t('Stop tasks')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!liveSelection.length || busy}
            onClick={() => void act('end')}
          >
            {t('End tasks')}
          </Button>
        </div>
      </div>
      {shown.length ? (
        <ResourceTable
          rows={shown}
          metric={metric}
          selected={liveSelection}
          disabled={busy}
          maxed={liveSelection.length >= RESOURCE_MONITOR_BATCH}
          onSort={setMetric}
          onSelect={(id, checked) =>
            setSelected(
              checked ? [...liveSelection, id] : liveSelection.filter((key) => key !== id),
            )
          }
        />
      ) : (
        <p role="status" className="py-6 text-secondary">
          {rows.length ? t('No results') : t('No active tasks to monitor.')}
        </p>
      )}
    </>
  )
}

function MonitorLoading() {
  return (
    <div role="status" aria-busy className="space-y-3">
      <span className="sr-only">{t('Loading…')}</span>
      <div aria-hidden className="h-8 w-64 max-w-full rounded-md bg-surface-muted" />
      <div aria-hidden className="h-12 rounded-md bg-surface-muted" />
      <div aria-hidden className="h-12 rounded-md bg-surface-muted" />
    </div>
  )
}
