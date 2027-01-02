import { Toggle } from '@base-ui/react/toggle'
import { ToggleGroup } from '@base-ui/react/toggle-group'
import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Button } from '../components/ui/button'
import { InputGroup, InputGroupInput } from '../components/ui/input-group'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../components/ui/menu'
import { t } from '../i18n'

import { levelLabel, searchName } from './connection-policy-labels'
import {
  groupByService,
  levelOf,
  levelsOf,
  matchesFilter,
  matchesQuery,
  writeFor,
} from './connection-policy-view'
import { ConnectionPolicyConfirm } from './ConnectionPolicyConfirm'
import { ConnectionPolicyGroup } from './ConnectionPolicyGroup'
import { useConnectionPolicies, useConnectionPolicyChange } from './use-connection-policies'

import type { ConnectionEffect, ConnectionPolicyEntry } from './connection-policy-contract'
import type { PolicyFilter, PolicyLevel } from './connection-policy-view'
import type { PendingChoice } from './ConnectionPolicyConfirm'

/** Past this many connections the services start closed, so the list opens as a short index. */
const OPEN_UP_TO = 20
const LEVELS = ['none', 'read', 'custom', 'all'] as const

const FILTER_CLASS =
  'inline-flex h-6 items-center px-2 text-[11px] text-secondary outline-none transition-colors hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus data-[pressed]:bg-surface-raised data-[pressed]:font-medium data-[pressed]:text-main'

const TAG_CLASS =
  'mr-1 rounded border border-dashed border-line-control px-1 text-[10px] text-tertiary'

const fitting = (entries: ConnectionPolicyEntry[]) =>
  entries.filter((entry) => levelsOf(entry).includes('custom'))

const toggled = (set: ReadonlySet<string>, key: string, on = !set.has(key)) => {
  const next = new Set(set)

  if (on) next.add(key)
  else next.delete(key)

  return next
}

function Legend() {
  return (
    <div className="space-y-0.5 rounded-md border border-line-control/60 bg-surface-sunken/60 px-2 py-1.5 text-secondary">
      <p>{t('No button pressed: not chosen yet, so the previous rules still apply.')}</p>
      <p>
        <span className={TAG_CLASS}>{t('All or nothing')}</span>
        {t('This connection does not tell its actions apart yet, so it is all actions or none.')}
      </p>
    </div>
  )
}

function Toolbar({
  query,
  onQuery,
  filter,
  onFilter,
  counts,
  shown,
  busy,
  onSetShown,
}: {
  query: string
  onQuery: (query: string) => void
  filter: PolicyFilter
  onFilter: (filter: PolicyFilter) => void
  counts: { all: number; unset: number }
  shown: number
  busy: boolean
  onSetShown: (level: PolicyLevel) => void
}) {
  const filters: [PolicyFilter, string][] = [
    ['all', t('All ({count})|connectionPermission', { count: counts.all })],
    ['unset', t('Not chosen ({count})', { count: counts.unset })],
    ['set', t('Chosen ({count})', { count: counts.all - counts.unset })],
  ]

  return (
    <>
      <InputGroup
        render={<label />}
        className="flex h-7 items-center gap-2 rounded-md border border-line-control bg-surface px-2"
      >
        <Search className="h-3.5 w-3.5 shrink-0 text-tertiary" strokeWidth={1.8} />
        <InputGroupInput
          aria-label={t('Search connections')}
          className="text-[12px] text-main placeholder:text-tertiary"
          placeholder={t('Search connections')}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
      </InputGroup>
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          value={[filter]}
          onValueChange={(next) => {
            if (next[0]) onFilter(next[0])
          }}
          aria-label={t('Show connections')}
          className="inline-flex divide-x divide-line-control overflow-hidden rounded-md border border-line-control"
        >
          {filters.map(([value, label]) => (
            <Toggle key={value} value={value} className={FILTER_CLASS}>
              {label}
            </Toggle>
          ))}
        </ToggleGroup>
        {shown > 0 && (
          <Menu>
            <MenuTrigger render={<Button variant="secondary" size="xs" disabled={busy} />}>
              {shown === counts.all
                ? t('Set all…|connectionPermission')
                : t('Set the {count} shown…', { count: shown })}
            </MenuTrigger>
            <MenuContent align="end">
              {LEVELS.map((level) => (
                <MenuItem key={level} onClick={() => onSetShown(level)}>
                  {levelLabel(level)}
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        )}
      </div>
    </>
  )
}

/**
 * Per connection, what this Bot may do; only the connection's manager sees and changes it. Built
 * for hundreds of connections: a search, a filter, one group per service with buttons that set the
 * whole service, and one short row per connection.
 */
export function BotConnectionPolicies({ teamId, botId }: { teamId: string; botId: string }) {
  const policies = useConnectionPolicies(teamId, botId, Boolean(teamId && botId))
  const save = useConnectionPolicyChange(teamId, botId)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<PolicyFilter>('all')
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [customOpen, setCustomOpen] = useState<ReadonlySet<string>>(new Set())
  const [pending, setPending] = useState<PendingChoice | null>(null)
  const [pendingEffects, setPendingEffects] = useState<ConnectionEffect[]>(['read'])
  const connections = useMemo(() => policies?.connections ?? [], [policies])
  const shown = useMemo(
    () =>
      connections.filter(
        (entry) => matchesFilter(entry, filter) && matchesQuery(entry, searchName(entry), query),
      ),
    [connections, filter, query],
  )
  const groups = useMemo(() => groupByService(shown), [shown])

  if (!connections.length) return null
  const busy = save.isPending
  const allOpen = connections.length <= OPEN_UP_TO || query.trim() !== ''

  const send = (
    entries: ConnectionPolicyEntry[],
    level: PolicyLevel,
    effects?: ConnectionEffect[],
  ) => {
    const changes = entries.flatMap((entry) => {
      const write = writeFor(entry, level, effects)

      return write ? [{ botId, connection: entry.connection, write }] : []
    })

    if (changes.length) save.mutate(changes)
  }

  const pickOne = (entry: ConnectionPolicyEntry, level: PolicyLevel) => {
    setCustomOpen((open) => toggled(open, entry.connection, level === 'custom'))
    if (level === 'custom' ? entry.policy.mode === 'selected' : level === levelOf(entry)) return
    if (level === 'all') {
      setPending({ level, entries: [entry], fitting: [entry], name: entry.name })
    } else send([entry], level)
  }

  const pickMany = (entries: ConnectionPolicyEntry[], level: PolicyLevel) => {
    const changing = entries.filter((entry) => level === 'custom' || levelOf(entry) !== level)
    const choice = { entries: changing, fitting: fitting(changing), name: changing[0]?.name ?? '' }

    if (!changing.length || (level === 'custom' && !choice.fitting.length)) return
    if (level === 'read' || (level === 'none' && changing.length === 1)) send(changing, level)
    else {
      setPendingEffects(['read'])
      setPending({ level, ...choice })
    }
  }

  const confirm = () => {
    if (pending?.level === 'custom') send(pending.fitting, 'custom', pendingEffects)
    else if (pending) send(pending.entries, pending.level)
    setPending(null)
  }

  return (
    <div className="space-y-2 px-3 py-2 text-xs">
      <div>
        <p className="font-medium text-main">{t('Connection permissions')}</p>
        <p className="text-secondary">
          {t('Choose what this Bot may do with each connection you manage.')}
        </p>
      </div>
      <Legend />
      <Toolbar
        query={query}
        onQuery={setQuery}
        filter={filter}
        onFilter={setFilter}
        counts={{
          all: connections.length,
          unset: connections.filter((entry) => entry.policy.mode === 'unset').length,
        }}
        shown={shown.length}
        busy={busy}
        onSetShown={(level) => pickMany(shown, level)}
      />
      {groups.length ? (
        <>
          <p className="text-tertiary">
            {t('Connections: {count} · services: {services}', {
              count: shown.length,
              services: groups.length,
            })}
          </p>
          <div className="space-y-1.5">
            {groups.map((group) => (
              <ConnectionPolicyGroup
                key={group.key}
                teamId={teamId}
                group={group}
                open={allOpen || opened.has(group.key)}
                busy={busy}
                customOpen={customOpen}
                onToggle={() => setOpened((open) => toggled(open, group.key))}
                onPick={pickOne}
                onPickAll={(level) => pickMany(group.entries, level)}
                onEffects={(entry, effects) => send([entry], 'custom', effects)}
              />
            ))}
          </div>
        </>
      ) : (
        <div className="space-y-1.5 py-3 text-center text-secondary">
          <p>{t('No connection matches this search.')}</p>
          <Button
            variant="secondary"
            size="xs"
            onClick={() => {
              setQuery('')
              setFilter('all')
            }}
          >
            {t('Clear filters')}
          </Button>
        </div>
      )}
      <ConnectionPolicyConfirm
        pending={pending}
        effects={pendingEffects}
        onEffects={setPendingEffects}
        onConfirm={confirm}
        onClose={() => setPending(null)}
      />
    </div>
  )
}
