// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { Plus, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'

import { useAgentUpdates } from '../../../hooks/useAgentUpdates'
import { useThisComputer } from '../../../hooks/useThisComputer'
import { t } from '../../../i18n'
import { agentName } from '../../../lib/agentName'
import { useConnectAiCard } from '../../../mexerica/connect-ai/state'
import { useAsksAlone } from '../../../mexerica/conversation-move/useAsksAlone'
import { useSteadyOrder } from '../../../mexerica/steady-order/useSteadyOrder'
import { agentProvider } from '../../../types/runtime'
import { useAgentDevices } from '../../../views/settings/useAgentDevices'
import { ConfirmDialog } from '../../ConfirmDialog'
import { SharedComputerLearnMore } from '../../SharedComputerLearnMore'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../ui/menu'
import { SummaryMenuNote, SummaryMenuRow } from '../summary/ChatSummaryRows'

import { AgentProviderIcon } from './icons'
import { RuntimeTrigger } from './RuntimeTrigger'
import { selectorBoxes } from './selectorBoxes'
import { SelectorBoxMenu } from './SelectorBoxMenu'
import { threadRuntimeName } from './threadBadges'
import { usePickerFixes } from './usePickerFixes'

import type { AgentDevice } from '../../../api/device-types'
import type { RuntimeInstance, RuntimeQuota } from '../../../types/runtime'
import type { ReactNode, RefObject } from 'react'

export type RuntimeControl = {
  /** Lets the selector ask each agent whether an update is available. */
  teamId?: string
  /** A team agent's update can be started from the list: the viewer administers the team. */
  canUpdateTeamAgents?: boolean
  value: {
    id?: string
    provider: RuntimeInstance['provider']
    label: string
    status?: RuntimeInstance['status']
  } | null
  options?: RuntimeInstance[]
  /** The open conversation: a teammate's computer may still be asking its owner about it. */
  sessionId?: string
  /** Provider usage per runtime id, for the trigger and the list. */
  quotas?: ReadonlyMap<string, RuntimeQuota>
  /** The model the selected agent answers with, once known: a Box's free one is warned about. */
  model?: string
  /** Picks the agent: the one a new conversation starts on, or — for an open
   *  conversation — the one it moves to. Absent, the list still shows each agent's
   *  state and fixes, with nothing to pick. */
  onSelect?: (runtimeId: string, access?: AgentDevice['access']) => void | Promise<void>
  /** Nothing can be picked right now: a move is in flight. A running turn does not block one (#4619). */
  selectDisabled?: boolean
  unavailable?: boolean
  /** A Bot's own last reply that failed (#7045). */
  offlineAgent?: {
    kind: 'failed'
    text: string
    action: { label: string; run: () => void } | null
  }
  /** The composer only reports on the agent; it is picked elsewhere, as a Bot's in its details. */
  statusOnly?: boolean
  /** Mexerica (MEP-2769): an open conversation its owner can move, from the message box's menu. */
  movable?: boolean
  loading?: boolean
  error?: string | null
  onSettings?: () => void
  /** New conversation: add a team agent in place, without leaving the conversation. */
  onAddAgent?: () => void
  /** New conversation, and the team has no agent to run: sending sets one up, the draft waits. */
  onConnectAgent?: () => void
  /** A pick that needs the user's go-ahead before it takes effect. */
  confirm?: {
    /** Names the question, which several pickers of one conversation are handed at once. */
    id: string
    title: string
    description: string
    details?: ReactNode
    sharedComputerDocs?: boolean
    confirmLabel: string
    icon?: ReactNode
    onConfirm: () => void | Promise<void>
    onCancel: () => void
  }
}

export function RuntimeSelector({
  menuOpen,
  onMenuOpenChange,
  teamId,
  canUpdateTeamAgents,
  value,
  options = [],
  quotas,
  onSelect,
  selectDisabled,
  unavailable,
  loading,
  error,
  onSettings,
  sessionId,
  onAddAgent,
  confirm,
  emptyLabel,
  onClear,
  asRow,
  rowFooter,
  asField,
  inComposer,
  anchor,
}: RuntimeControl & {
  /** Lets the composer open the list, e.g. from the agent-status banner. */
  menuOpen?: boolean
  onMenuOpenChange?: (open: boolean) => void
  /** Shown when no agent is chosen, in place of "Choose runtime". */
  emptyLabel?: string
  /** Offers a first item that clears the choice, labelled with emptyLabel. */
  onClear?: () => void
  /** A row of a details panel, opening the list under it, instead of a composer chip. */
  asRow?: boolean
  /** Under the row, inside its button: lit and opened with it. */
  rowFooter?: ReactNode
  /** A full-width form field, boxed like the other inputs of a dialog, instead of a composer chip. Its list opens below. */
  asField?: boolean
  inComposer?: boolean
  /** Mexerica (MEP-2769): another button stands for the list, which opens on it with no chip of its own. */
  anchor?: RefObject<HTMLElement | null>
}) {
  const owner = useThisComputer()
  const asks = useAsksAlone(confirm?.id)
  const selected = value?.id ? options.find((instance) => instance.id === value.id) : undefined
  const [internalOpen, setInternalOpen] = useState(false)
  const open = menuOpen ?? internalOpen
  const setOpen = (next: boolean) => {
    setInternalOpen(next)
    onMenuOpenChange?.(next)
  }
  const devices = useAgentDevices(() => 5_000, teamId, {
    metrics: true,
    enabled: open && Boolean(teamId),
    teamId,
  })
  const groups = useSteadyOrder(selectorBoxes(options, devices.list?.devices), open)
  const label = value
    ? agentName(selected ?? { ...(value.id ? { id: value.id } : {}), label: value.label }, owner)
    : loading
      ? t('Loading runtimes…')
      : (emptyLabel ?? t('Choose runtime'))
  const card = useConnectAiCard(value?.id)
  const updates = useAgentUpdates(teamId, options, canUpdateTeamAgents)
  const { fixes, dialogs } = usePickerFixes({
    teamId,
    isTeamAdmin: Boolean(canUpdateTeamAgents),
    open,
    closeMenu: () => setOpen(false),
    onSettings,
    sessionId,
  })
  const title = value ? `${label} · ${agentProvider(value.provider).label}` : label

  return (
    <>
      {dialogs}
      {confirm && asks && (
        <ConfirmDialog
          open
          title={confirm.title}
          description={
            <>
              {confirm.description} {confirm.sharedComputerDocs && <SharedComputerLearnMore />}
              {confirm.details}
            </>
          }
          confirmLabel={confirm.confirmLabel}
          icon={confirm.icon}
          onConfirm={confirm.onConfirm}
          onClose={confirm.onCancel}
        />
      )}
      <Menu open={open} onOpenChange={setOpen}>
        {anchor ? (
          // The menu library ties the computers' submenus to the list through its trigger.
          createPortal(<MenuTrigger hidden tabIndex={-1} aria-hidden />, document.body)
        ) : asRow ? (
          <SummaryMenuRow
            aria-label={t('Runtime: {label}', { label })}
            title={title}
            icon={
              <AgentProviderIcon
                provider={value?.provider}
                runtimeId={value?.id}
                className="size-3.5"
              />
            }
            label={t('Where it runs')}
            footer={rowFooter}
            note={
              <SummaryMenuNote>
                {(value && !card && threadRuntimeName(value.provider, label)) || label}
                {unavailable && ` · ${t('Unavailable')}`}
              </SummaryMenuNote>
            }
          />
        ) : (
          <RuntimeTrigger
            {...{
              value,
              options,
              quotas,
              loading,
              unavailable,
              asField,
              label,
              title,
              inComposer,
              open,
            }}
          />
        )}
        <MenuContent
          anchor={anchor}
          finalFocus={anchor}
          side={asRow || asField ? 'bottom' : 'top'}
          align={asField ? 'start' : 'end'}
          className={asField ? 'w-[var(--anchor-width)] min-w-72' : 'w-72'}
        >
          {error && <p className="px-2 py-2 text-xs text-error">{error}</p>}
          {!loading && !error && groups.length === 0 && (
            <p className="px-2 py-2 text-xs text-tertiary">
              {t('Connect a runtime in Settings → Computers to get started.')}
            </p>
          )}
          <div className="max-h-96 overflow-auto">
            {onClear && (
              <MenuItem disabled={selectDisabled} onClick={onClear}>
                {emptyLabel ?? t('None')}
              </MenuItem>
            )}
            {groups.map((group) => (
              <SelectorBoxMenu
                key={group.id}
                group={group}
                selectedId={value?.id}
                metricsUnavailable={devices.error}
                quotas={quotas}
                updates={updates}
                fixes={fixes}
                selectDisabled={selectDisabled}
                onSelect={onSelect ? (id, access) => void onSelect(id, access) : undefined}
              />
            ))}
          </div>
          {(onAddAgent ?? onSettings) && (
            <>
              {groups.length > 0 && <MenuSeparator />}
              {onAddAgent ? (
                <MenuItem icon={<Plus className="h-3.5 w-3.5" />} onClick={onAddAgent}>
                  {t('Add new runtime')}
                </MenuItem>
              ) : (
                <MenuItem icon={<Settings2 className="h-3.5 w-3.5" />} onClick={onSettings}>
                  {t('Manage computers and runtimes')}
                </MenuItem>
              )}
            </>
          )}
        </MenuContent>
      </Menu>
    </>
  )
}
