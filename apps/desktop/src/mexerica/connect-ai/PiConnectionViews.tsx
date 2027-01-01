import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'
import { PageCrumbs } from '../shell/PageCrumbs'

import { cardName } from './cardName'
import { Field } from './ConnectAiParts'
import { GoogleAccess } from './GoogleAccess'
import { ProviderLogo } from './logos/ProviderLogo'

import type { PiConnectionRow } from '../../../shared/mexerica/pi-connections'
import type { usePiConnections } from './usePiConnections'

const served = (count: number) =>
  count === 1 ? t('Serves 1 model') : t('Serves {count} models', { count })

/** Every connection by key this computer's own agent keeps, each opening its page. */
export function PiConnectionList({
  connections,
  onOpen,
}: {
  connections: PiConnectionRow[]
  onOpen: (id: string) => void
}) {
  if (!connections.length) return null

  return (
    <section className="mt-6 space-y-2" aria-label={t('Access keys')}>
      <h2 className="text-sm font-semibold text-main">{t('Access keys')}</h2>
      <ul className="divide-y divide-line-control overflow-hidden rounded-lg border border-line-control">
        {connections.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              onClick={() => onOpen(row.id)}
              className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-state-hover"
            >
              <ProviderLogo id={row.card} name={cardName(row.card)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-main">{row.name}</span>
                <span className="block truncate text-xs text-tertiary">
                  {[
                    row.ready ? undefined : t('Unavailable right now'),
                    row.host,
                    served(row.models),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-tertiary" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** One of those connections: its name, its key and its removal. */
function PiConnectionDetail({
  connection,
  teamId,
  heading: Heading,
  change,
  onRemoved,
}: {
  connection: PiConnectionRow
  teamId?: string
  heading: 'h1' | 'h2'
  change: ReturnType<typeof usePiConnections>['change']
  onRemoved: () => void
}) {
  const { id, name, card } = connection
  const [editing, setEditing] = useState<'name' | 'key'>()
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)
  const value = typed.trim()
  const edit = (field: 'name' | 'key' | undefined) => {
    setTyped(field === 'name' ? name : '')
    setEditing(field)
  }

  const save = async () => {
    setBusy(true)
    const saved =
      editing === 'key'
        ? await change(t('Could not connect {name}', { name }), () =>
            window.api.piConnectionKey?.(id, value),
          )
        : await change(t('Rename connection'), () => window.api.piConnectionRename?.(id, value))

    setBusy(false)
    if (saved) edit(undefined)
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <ProviderLogo id={card} name={cardName(card)} />
        <div className="min-w-0 flex-1">
          <Heading className="break-words text-[20px] font-semibold text-main">{name}</Heading>
          <p className="text-xs text-tertiary">
            {[
              connection.ready ? t('Ready') : t('Unavailable right now'),
              connection.host,
              served(connection.models),
            ].join(' · ')}
          </p>
        </div>
        <span className="flex flex-wrap gap-1">
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={busy}
            onClick={() => edit('name')}
          >
            {t('Rename')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={busy}
            onClick={() => edit('key')}
          >
            {t('Replace key')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={busy}
            onClick={() => setRemoving(true)}
          >
            {t('Remove')}
          </Button>
        </span>
      </div>
      {editing && (
        <form
          className="max-w-xl space-y-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (value && !busy) void save()
          }}
        >
          <Field label={editing === 'key' ? t('Access key') : t('Connection name')}>
            <input
              key={editing}
              type={editing === 'key' ? 'password' : 'text'}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              className={inputClasses}
              disabled={busy}
              maxLength={editing === 'key' ? 4096 : 100}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              type="button"
              disabled={busy}
              onClick={() => edit(undefined)}
            >
              {t('Cancel')}
            </Button>
            <Button size="sm" type="submit" disabled={busy || !value}>
              {busy ? t('Saving…') : t('Save')}
            </Button>
          </div>
        </form>
      )}
      {card === 'google' && teamId && (
        <GoogleAccess teamId={teamId} connectionId={id} disabled={busy} />
      )}
      <AppAlertDialog
        open={removing}
        destructive
        title={t('Remove {name}?', { name })}
        description={t('{name} and its key are removed from this computer.', { name })}
        confirmLabel={t('Remove')}
        onConfirm={async () => {
          if (await change(t('Could not remove'), () => window.api.piConnectionRemove?.(id)))
            onRemoved()
        }}
        onClose={() => setRemoving(false)}
      />
    </div>
  )
}

/** The page of one connection, which is gone once the connection is. */
export function PiConnectionPage({
  id,
  teamId,
  connections,
  change,
  heading,
  onLeave,
}: Pick<ReturnType<typeof usePiConnections>, 'connections' | 'change'> & {
  id: string
  teamId?: string
  heading: 'h1' | 'h2'
  onLeave: () => void
}) {
  const connection = connections.find((row) => row.id === id)

  return (
    <>
      <PageCrumbs
        home={t('Connect your AI')}
        trail={[{ label: connection?.name ?? t('Access keys') }]}
        onHome={onLeave}
      />
      {connection && (
        <PiConnectionDetail
          key={id}
          connection={connection}
          teamId={teamId}
          heading={heading}
          change={change}
          onRemoved={onLeave}
        />
      )}
    </>
  )
}
