import { useState } from 'react'

import { ConfirmDialog } from '../components/ConfirmDialog'
import { Checkbox } from '../components/ui/checkbox'
import { AppSelect } from '../components/ui/select'
import { t } from '../i18n'

import { ConnectionLogo } from './composio/ConnectionLogo'
import { policyReach } from './connection-policy-contract'
import { useConnectionPolicies, useConnectionPolicyChange } from './use-connection-policies'

import type {
  ConnectionEffect,
  ConnectionPolicyEntry,
  ConnectionPolicyMode,
} from './connection-policy-contract'

const effectLabel = (effect: ConnectionEffect) =>
  ({
    read: t('Read|connection permission'),
    create: t('Create|connection permission'),
    edit: t('Edit|connection permission'),
    delete: t('Delete|connection permission'),
  })[effect]

function summary(entry: ConnectionPolicyEntry): string {
  if (entry.policy.mode === 'unset') return t('Not chosen yet: the previous rules still apply.')
  const reach = policyReach(entry)
  const allowed = reach.allowed.map(effectLabel)
  const blocked = reach.blocked.map(effectLabel)

  if (reach.unclassifiedAllowed) allowed.push(t('unclassified actions'))
  else blocked.push(t('unclassified actions'))

  return t('On this Bot, {name} allows: {allowed}. Blocked: {blocked}.', {
    name: entry.name,
    allowed: allowed.join(', ') || t('nothing|connection permission'),
    blocked: blocked.join(', ') || t('nothing|connection permission'),
  })
}

function ConnectionPolicyRow({
  teamId,
  entry,
  busy,
  onMode,
  onEffects,
}: {
  teamId: string
  entry: ConnectionPolicyEntry
  busy: boolean
  onMode: (mode: ConnectionPolicyMode) => void
  onEffects: (effects: ConnectionEffect[]) => void
}) {
  const { mode, effects } = entry.policy

  return (
    <div className="space-y-1.5">
      <div className="flex min-w-0 items-center gap-2">
        {entry.source === 'composio' && (
          <ConnectionLogo teamId={teamId} toolkit={entry.service} name={entry.name} size={16} />
        )}
        <p className="min-w-0 truncate text-main" title={entry.account ?? undefined}>
          {entry.name}
          {entry.account && <span className="text-secondary"> · {entry.account}</span>}
        </p>
      </div>
      <AppSelect
        ariaLabel={t('What this Bot may do with {name}', { name: entry.name })}
        value={mode === 'unset' ? '' : mode}
        disabled={busy}
        onValueChange={(value) => value && onMode(value as ConnectionPolicyMode)}
        options={[
          ...(mode === 'unset' ? [{ value: '', label: t('Not chosen yet') }] : []),
          { value: 'none', label: t('No access|connection permission') },
          ...(entry.applicableEffects.length
            ? [{ value: 'selected', label: t('Selected actions|connection permission') }]
            : []),
          { value: 'all', label: t('All actions of this account, including new ones') },
        ]}
        size="sm"
      />
      {mode === 'selected' && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {entry.applicableEffects.map((effect) => (
            <label key={effect} className="flex items-center gap-1.5 text-main">
              <Checkbox
                checked={effects.includes(effect)}
                disabled={busy}
                onCheckedChange={(checked) =>
                  onEffects(
                    checked ? [...effects, effect] : effects.filter((each) => each !== effect),
                  )
                }
              />
              {effectLabel(effect)}
            </label>
          ))}
        </div>
      )}
      {!entry.applicableEffects.length && (
        <p className="text-secondary">
          {t('This connection does not tell its actions apart yet, so it is all actions or none.')}
        </p>
      )}
      <p className="text-secondary">{summary(entry)}</p>
    </div>
  )
}

/** Per connection, what this Bot may do; only the connection's manager sees and changes it. */
export function BotConnectionPolicies({ teamId, botId }: { teamId: string; botId: string }) {
  const policies = useConnectionPolicies(teamId, botId, Boolean(teamId && botId))
  const save = useConnectionPolicyChange(teamId, botId)
  const [confirmAll, setConfirmAll] = useState<ConnectionPolicyEntry | null>(null)

  if (!policies?.connections.length) return null
  const write = (
    entry: ConnectionPolicyEntry,
    mode: ConnectionPolicyMode,
    effects = entry.policy.effects,
  ) => {
    const { revision } = entry.policy

    save.mutate({
      botId,
      connection: entry.connection,
      write:
        mode === 'all'
          ? { mode, confirmAllActions: true, revision }
          : mode === 'selected'
            ? { mode, effects, revision }
            : { mode, revision },
    })
  }

  return (
    <div className="space-y-3 px-3 py-2 text-xs">
      <div>
        <p className="font-medium text-main">{t('Connection permissions')}</p>
        <p className="text-secondary">
          {t('Choose what this Bot may do with each connection you manage.')}
        </p>
      </div>
      {policies.connections.map((entry) => (
        <ConnectionPolicyRow
          key={entry.connection}
          teamId={teamId}
          entry={entry}
          busy={save.isPending}
          onMode={(mode) =>
            mode === 'all'
              ? setConfirmAll(entry)
              : write(entry, mode, mode === 'selected' ? [] : entry.policy.effects)
          }
          onEffects={(effects) => write(entry, 'selected', effects)}
        />
      ))}
      <ConfirmDialog
        open={confirmAll !== null}
        title={t('All actions of this account, including new ones')}
        description={t(
          'This Bot will be able to run every action of {name}, including new and unclassified ones. The account itself still decides what it can reach.',
          { name: confirmAll?.name ?? '' },
        )}
        confirmLabel={t('Allow all actions')}
        onConfirm={() => {
          if (confirmAll) write(confirmAll, 'all')
          setConfirmAll(null)
        }}
        onClose={() => setConfirmAll(null)}
      />
    </div>
  )
}
