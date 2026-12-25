// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Collapsible } from '@base-ui/react/collapsible'
import { ChevronDown, Plug, SlidersHorizontal } from 'lucide-react'

import { focusRingClass, SummaryRow } from '../../components/agent/summary/ChatSummaryRows'
import { t } from '../../i18n'
import { useServiceName } from '../connection-policy-labels'
import { groupByService, levelOf } from '../connection-policy-view'
import { ServiceLogo } from '../ConnectionPolicyGroup'
import { useConnectionPolicies } from '../use-connection-policies'

import { openBotEditor } from './openBotEditor'

import type { ConnectionPolicyEntry } from '../connection-policy-contract'
import type { ServiceGroup } from '../connection-policy-view'

const open = (entry: ConnectionPolicyEntry) => {
  const level = levelOf(entry)

  return level === 'custom' ? entry.policy.effects.length > 0 : level !== null && level !== 'none'
}

/**
 * A service once, however many accounts it has and wherever they were connected; each MCP server
 * by its own name.
 */
function rowsOf(entries: ConnectionPolicyEntry[]) {
  const rows = new Map<string, ServiceGroup>()

  for (const group of groupByService(entries)) {
    if (group.source === 'mcp')
      for (const entry of group.entries)
        rows.set(entry.connection, { ...group, key: entry.connection, entries: [entry] })
    else if (!rows.has(group.logoSlug)) rows.set(group.logoSlug, group)
  }

  return [...rows.values()]
}

function Row({ teamId, group }: { teamId: string; group: ServiceGroup }) {
  const service = useServiceName(teamId, group)
  const name = group.source === 'mcp' ? group.entries[0].name : service

  return (
    <li>
      <SummaryRow
        icon={<ServiceLogo teamId={teamId} group={group} name={name} size={14} />}
        label={name}
      />
    </li>
  )
}

/**
 * The connections its owner opened to this Bot, beside its chat: folded, icons and short names
 * only. What each one may do is read and changed in the Bot's editor, from the same permissions.
 */
export function BotConnectionsSummary({ teamId, botId }: { teamId: string; botId: string }) {
  const connections = useConnectionPolicies(teamId, botId, Boolean(teamId && botId))?.connections

  if (!connections?.length) return null
  const rows = rowsOf(connections.filter(open))

  return (
    <Collapsible.Root>
      <Collapsible.Trigger
        className={`group -mx-1.5 flex h-7 w-[calc(100%+0.75rem)] min-w-0 items-center gap-3 rounded-md px-1.5 text-start text-[13px] text-main transition-colors hover:bg-state-hover motion-reduce:transition-none ${focusRingClass}`}
      >
        <span className="flex size-4 shrink-0 items-center justify-center text-tertiary">
          <Plug aria-hidden className="size-3.5" strokeWidth={1.8} />
        </span>
        <span className="min-w-0 flex-1 truncate leading-7">{t('Connections')}</span>
        <span className="flex shrink-0 items-center gap-1 text-[12px] text-tertiary">
          {rows.length}
          <ChevronDown
            aria-hidden
            className="size-3.5 transition-transform group-data-[panel-open]:rotate-180 motion-reduce:transition-none"
            strokeWidth={1.8}
          />
        </span>
      </Collapsible.Trigger>
      <Collapsible.Panel className="t-acc-collapsible">
        <div className="flex flex-col ps-7">
          {rows.length ? (
            <ul aria-label={t('Connections')}>
              {rows.map((group) => (
                <Row key={group.key} teamId={teamId} group={group} />
              ))}
            </ul>
          ) : (
            <p className="py-1 text-[12px] text-tertiary">
              {connections.some((entry) => levelOf(entry) === null)
                ? t('No connection chosen for this Bot yet.')
                : t('No connection allowed for this Bot.')}
            </p>
          )}
          <SummaryRow
            icon={<SlidersHorizontal aria-hidden className="size-3.5" strokeWidth={1.8} />}
            label={t('See the Bot’s connections')}
            onClick={() => openBotEditor(botId, 'connections')}
          />
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}
