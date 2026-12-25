import { Toggle } from '@base-ui/react/toggle'
import { ToggleGroup } from '@base-ui/react/toggle-group'
import clsx from 'clsx'
import { ChevronRight, Server } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../components/ui/button'
import { Checkbox } from '../components/ui/checkbox'
import { t } from '../i18n'

import { ConnectionLogo } from './composio/ConnectionLogo'
import { SourceTag } from './composio/SourceTag'
import { effectLabel, levelLabel, useServiceName } from './connection-policy-labels'
import { accountLabel, groupLevels, levelOf, levelsOf, sharedLevel } from './connection-policy-view'

import type { ConnectionEffect, ConnectionPolicyEntry } from './connection-policy-contract'
import type { PolicyLevel, ServiceGroup } from './connection-policy-view'

/** A long service shows this many connections until the owner asks for the rest. */
const SHOWN_ROWS = 25

const SEGMENT_CLASS =
  'inline-flex h-6 items-center px-2 text-[11px] text-secondary outline-none transition-colors hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus data-[pressed]:bg-action-primary data-[pressed]:font-medium data-[pressed]:text-inverse data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40'

export function ServiceLogo({
  teamId,
  group,
  name,
  size,
}: {
  teamId: string
  group: ServiceGroup
  name: string
  size: number
}) {
  if (group.source === 'mcp') {
    return <Server aria-hidden className="flex-none text-tertiary" size={size} strokeWidth={1.8} />
  }

  return <ConnectionLogo teamId={teamId} toolkit={group.logoSlug} name={name} size={size} />
}

/** One click per level; nothing is pressed while the choice is still open or differs. */
export function PolicyLevelButtons({
  label,
  levels,
  level,
  disabled,
  onPick,
}: {
  label: string
  levels: PolicyLevel[]
  level: PolicyLevel | null
  disabled: boolean
  onPick: (level: PolicyLevel) => void
}) {
  return (
    <ToggleGroup
      value={level ? [level] : []}
      onValueChange={(next) => {
        const picked = next[0] as PolicyLevel | undefined

        if (picked) onPick(picked)
        else if (level) onPick(level)
      }}
      disabled={disabled}
      aria-label={label}
      className={clsx(
        'inline-flex flex-none divide-x divide-line-control overflow-hidden rounded-md border border-line-control',
        !level && 'border-dashed',
      )}
    >
      {levels.map((each) => (
        <Toggle key={each} value={each} className={SEGMENT_CLASS}>
          {levelLabel(each)}
        </Toggle>
      ))}
    </ToggleGroup>
  )
}

function ConnectionRow({
  teamId,
  group,
  serviceName,
  entry,
  busy,
  customOpen,
  onPick,
  onEffects,
}: {
  teamId: string
  group: ServiceGroup
  serviceName: string
  entry: ConnectionPolicyEntry
  busy: boolean
  customOpen: boolean
  onPick: (entry: ConnectionPolicyEntry, level: PolicyLevel) => void
  onEffects: (entry: ConnectionPolicyEntry, effects: ConnectionEffect[]) => void
}) {
  const level = levelOf(entry)
  const { name, account } = accountLabel(entry)
  const { effects } = entry.policy

  return (
    <li className="space-y-1.5 border-t border-line-control/60 py-1.5 pl-6 pr-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <div className="flex min-w-0 flex-1 basis-40 items-center gap-1.5">
          <ServiceLogo teamId={teamId} group={group} name={serviceName} size={14} />
          <p
            className="min-w-0 truncate text-main"
            title={[name, account].filter(Boolean).join(' · ')}
          >
            {name}
            {account && <span className="text-secondary"> · {account}</span>}
          </p>
          {!entry.applicableEffects.length && (
            <span
              className="flex-none rounded border border-dashed border-line-control px-1 text-[10px] text-tertiary"
              title={t(
                'This connection does not tell its actions apart yet, so it is all actions or none.',
              )}
            >
              {t('All or nothing')}
            </span>
          )}
        </div>
        <PolicyLevelButtons
          label={t('What this Bot may do with {name}', { name: `${serviceName} · ${name}` })}
          levels={levelsOf(entry)}
          level={level}
          disabled={busy}
          onPick={(picked) => onPick(entry, picked)}
        />
      </div>
      {(level === 'custom' || (customOpen && entry.policy.mode === 'selected')) && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 pl-5">
          {entry.applicableEffects.map((effect) => (
            <label key={effect} className="flex items-center gap-1.5 text-main">
              <Checkbox
                checked={effects.includes(effect)}
                disabled={busy}
                onCheckedChange={(checked) =>
                  onEffects(
                    entry,
                    checked ? [...effects, effect] : effects.filter((each) => each !== effect),
                  )
                }
              />
              {effectLabel(effect)}
            </label>
          ))}
        </div>
      )}
    </li>
  )
}

/**
 * One service: its logo, name, origin and counts, buttons that set every connection of it at once,
 * and, when open, a short row per connection.
 */
export function ConnectionPolicyGroup({
  teamId,
  group,
  open,
  busy,
  customOpen,
  onToggle,
  onPick,
  onPickAll,
  onEffects,
}: {
  teamId: string
  group: ServiceGroup
  open: boolean
  busy: boolean
  customOpen: ReadonlySet<string>
  onToggle: () => void
  onPick: (entry: ConnectionPolicyEntry, level: PolicyLevel) => void
  onPickAll: (level: PolicyLevel) => void
  onEffects: (entry: ConnectionPolicyEntry, effects: ConnectionEffect[]) => void
}) {
  const [showAll, setShowAll] = useState(false)
  const serviceName = useServiceName(teamId, group)
  const { entries } = group
  const unset = entries.filter((entry) => entry.policy.mode === 'unset').length
  const shared = sharedLevel(entries)
  const rows = showAll ? entries : entries.slice(0, SHOWN_ROWS)

  return (
    <section className="overflow-hidden rounded-md border border-line-control">
      <div className="space-y-1.5 bg-surface-sunken/60 px-2 py-1.5">
        <button
          type="button"
          className="flex w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
          aria-expanded={open}
          onClick={onToggle}
        >
          <ChevronRight
            aria-hidden
            size={12}
            className={clsx('flex-none text-tertiary transition-transform', open && 'rotate-90')}
          />
          <ServiceLogo teamId={teamId} group={group} name={serviceName} size={16} />
          <span className="min-w-0 shrink truncate font-medium text-main" title={serviceName}>
            {serviceName}
          </span>
          {group.source !== 'mcp' && (
            <SourceTag source={group.source === 'personal' ? 'native' : 'plugins'} />
          )}
          <span
            className="flex-none rounded-full bg-surface-raised px-1.5 tabular-nums text-tertiary"
            title={t('Connections: {count}', { count: entries.length })}
          >
            {entries.length}
          </span>
          {unset > 0 && (
            <span className="flex-none text-warning">
              {t('{count} not chosen|connectionPermission', { count: unset })}
            </span>
          )}
        </button>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-[18px]">
          <PolicyLevelButtons
            label={t('What this Bot may do with every {name} connection', { name: serviceName })}
            levels={groupLevels(entries)}
            level={shared}
            disabled={busy}
            onPick={onPickAll}
          />
          {new Set(entries.map(levelOf)).size > 1 && (
            <span className="text-tertiary">{t('Mixed: one click sets them all')}</span>
          )}
        </div>
      </div>
      {open && (
        <ul>
          {rows.map((entry) => (
            <ConnectionRow
              key={entry.connection}
              teamId={teamId}
              group={group}
              serviceName={serviceName}
              entry={entry}
              busy={busy}
              customOpen={customOpen.has(entry.connection)}
              onPick={onPick}
              onEffects={onEffects}
            />
          ))}
          {rows.length < entries.length && (
            <li className="border-t border-line-control/60 py-1.5 pl-6">
              <Button variant="ghost" size="xs" onClick={() => setShowAll(true)}>
                {t('Show {count} more', { count: entries.length - rows.length })}
              </Button>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}
