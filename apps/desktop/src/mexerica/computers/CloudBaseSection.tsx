import { useMutation } from '@tanstack/react-query'
import { Ellipsis, Moon } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { InlineRename } from '../../components/ui/inline-rename'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../components/ui/menu'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { baseState } from './base-state'
import { BaseTile } from './BaseTile'
import { cloudWorkKey, useCloudWorkStatus } from './cloud-work'
import { CloudStatusRetry } from './CloudStatusRetry'
import { ComputerName, ComputerStatus } from './ComputerDetails'
import { hoursAndMinutes } from './hours'

import type { AgentDevice } from '../../api/device-types'
import type { CloudBase } from './cloud-work'
import type { ReactNode } from 'react'

const dated = (value: string, style: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, style).format(new Date(value))

/** The person's base computer, below the computers they connected. */
export function CloudBaseSection({
  teamId,
  device,
  onChanged,
  onOpenConversation,
}: {
  teamId: string
  /** Its entry in the computer list, which still shows it when the cloud status does not answer. */
  device?: AgentDevice
  onChanged: () => void
  onOpenConversation?: (sessionId: string) => void
}) {
  const { data, isError, refetch } = useCloudWorkStatus(teamId)
  const base = data?.availability.base

  if (!base && !device) return null
  const changed = () => {
    onChanged()
    void queryClient.invalidateQueries({ queryKey: cloudWorkKey(teamId) })
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
  }

  return (
    <section aria-label={t('Cloud')} className="mt-6 space-y-2">
      <h3 className="text-xs font-semibold text-secondary">{t('Cloud')}</h3>
      <BaseCard
        teamId={teamId}
        deviceId={base?.deviceId ?? device?.deviceId ?? ''}
        name={base?.name ?? device?.label ?? ''}
        base={base}
        hoursLeft={data?.availability.hoursLeft}
        onChanged={changed}
        onOpenConversation={onOpenConversation}
      />
      {isError && <CloudStatusRetry onRetry={() => void refetch()} />}
      <p className="text-xs text-tertiary">
        {t(
          'Other Tasks in the cloud each use a new computer of their own. Those are not listed here.',
        )}
      </p>
    </section>
  )
}

function BaseCard({
  teamId,
  deviceId,
  name,
  base,
  hoursLeft,
  onChanged,
  onOpenConversation,
}: {
  teamId: string
  deviceId: string
  name: string
  base?: CloudBase
  hoursLeft?: number
  onChanged: () => void
  onOpenConversation?: (sessionId: string) => void
}) {
  const [renaming, setRenaming] = useState(false)
  const [removing, setRemoving] = useState(false)
  const task = base?.lastTaskId
  const remove = useMutation(
    { mutationFn: () => api.deviceRemove(deviceId, teamId), onSuccess: onChanged },
    queryClient,
  )

  return (
    <div
      data-cloud-device-id={deviceId}
      tabIndex={-1}
      className="min-w-0 rounded-xl border border-line-control/60 bg-surface"
    >
      <div className="flex items-start gap-3 px-4 py-3">
        <BaseTile />
        <div className="min-w-0 flex-1 space-y-1">
          <ComputerName here={false}>
            <InlineRename
              value={name}
              canEdit={!base?.left}
              editing={renaming}
              onEditingChange={setRenaming}
              ariaLabel={t('Computer name')}
              maxLength={200}
              errorTitle={t('Could not rename computer')}
              className="max-w-full focus-visible:outline-line-focus"
              onSave={async (label) => {
                await api.boxRename(deviceId, teamId, label)
                onChanged()
              }}
            />
          </ComputerName>
          <p className="text-xs text-secondary">{t('Keeps its files · sleeps and wakes')}</p>
        </div>
        {base && (
          <span className="flex h-7 items-center gap-1.5 text-xs text-secondary">
            {base.state === 'asleep' && !base.failed && <Moon aria-hidden className="size-3.5" />}
            <ComputerStatus
              live={base.state === 'on' && !base.starting}
              restarting={base.starting === true}
            >
              {baseState(base)}
            </ComputerStatus>
          </span>
        )}
        <Menu>
          <MenuTrigger
            aria-label={t('Manage {name}', { name })}
            render={<Button size="icon-sm" variant="ghost" />}
          >
            <Ellipsis className="h-4 w-4" />
          </MenuTrigger>
          <MenuContent align="end">
            {task && !base.left && onOpenConversation && (
              <MenuItem onClick={() => onOpenConversation(task)}>{t('Open last Task')}</MenuItem>
            )}
            {!base?.left && <MenuItem onClick={() => setRenaming(true)}>{t('Rename')}</MenuItem>}
            <MenuSeparator />
            <MenuItem destructive onClick={() => setRemoving(true)}>
              {t('Remove')}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
      {base && <BaseFacts base={base} hoursLeft={hoursLeft} />}
      <ConfirmDialog
        open={removing}
        title={t('Remove base computer?')}
        description={
          <>
            {t(
              'Files that exist only on it are deleted and cannot be recovered. Download what you want to keep first.',
            )}
            <span className="mt-2 block">
              {t('Your next Tasks in the cloud use a new computer.')}
            </span>
          </>
        }
        destructive
        confirmLabel={t('Remove and delete files')}
        // A failure stays in the dialog, which says it and lets the person try again.
        onConfirm={async () => {
          await remove.mutateAsync()
        }}
        onClose={() => setRemoving(false)}
      />
    </div>
  )
}

function BaseFacts({ base, hoursLeft }: { base: CloudBase; hoursLeft?: number }) {
  const facts: [string, ReactNode][] = [
    [
      t('Last used'),
      base.usedAt
        ? dated(base.usedAt, { dateStyle: 'medium', timeStyle: 'short' })
        : t('Not used yet'),
    ],
    [t('On this month'), hoursAndMinutes(base.hours)],
    ...(hoursLeft === undefined || base.left
      ? []
      : ([[t('Left in the plan'), hoursAndMinutes(hoursLeft)]] as [string, ReactNode][])),
    [t('Who uses it'), t('Only you')],
  ]

  return (
    <>
      {(base.left || base.atRisk) && (
        <p role="status" className="border-t border-line-control/60 px-4 py-3 text-xs text-warning">
          {base.left
            ? t('You are no longer in its team. All you can do is remove it.')
            : t('Its files may be lost from {date}. Send it a message or download what you need.', {
                date: dated(base.atRisk ?? '', { dateStyle: 'long' }),
              })}
        </p>
      )}
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-x-4 gap-y-3 border-t border-line-control/60 px-4 py-3 text-xs">
        {facts.map(([label, value]) => (
          <div key={label} className="grid gap-1">
            <dt className="text-secondary">{label}</dt>
            <dd className="font-semibold tabular-nums text-main">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}
