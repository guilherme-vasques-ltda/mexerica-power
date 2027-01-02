// The keys of the Vault a project's work may use: the person's own (MEP-2945) and the ones its people
// share there (MEP-3041). Names only: a value is never shown here.
import { Plus } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { CloudKeysAuto } from '../../cloud-keys/CloudKeysAuto'
import { useCloudWorkStatus } from '../../computers/cloud-work'
import { requestSettingsSection } from '../../settings-link/openSettings'

import { AddKeys } from './vault/AddKeys'
import { inWords } from './vault/in-words'
import { Own, Shared } from './vault/lists'
import { useProjectVault } from './vault/useProjectVault'

import type { ProjectVault, ProjectVaultSharing } from '../../../../shared/mexerica/project-vault'
import type { Place } from './vault/AddKeys'
import type { Key } from './vault/lists'

/** What waits for a yes; `done` tells whoever asked how it ended. */
type Asking =
  { kind: 'share'; keys: Key[]; done: (shared: boolean) => void } | { kind: 'remove'; key: Key }

export function VaultPanel({ teamId, projectId }: { teamId: string; projectId: string }) {
  const { userId, vault, choose, place, saving } = useProjectVault(teamId, projectId)
  const [adding, setAdding] = useState<'one' | 'several' | null>(null)
  const [asking, setAsking] = useState<Asking | null>(null)
  const cloud = useCloudWorkStatus(teamId).data?.availability
  const offered = cloud && (cloud.available || cloud.reason !== 'off')
  const { data } = vault
  const sharing = data?.sharing

  /** One at a time: each answer is what the next one starts from. */
  async function put(keys: Key[], to: 'own' | 'shared' | 'none', on: boolean, audience?: string) {
    try {
      let last: ProjectVault | undefined

      for (const { id } of keys)
        last = await place.mutateAsync({ item: id, to, on, ...(audience ? { audience } : {}) })
      if (last?.sharing?.closing)
        toast.info(
          t('A computer did not answer'),
          t('What an Agent had open there goes within 10 minutes.'),
        )

      return true
    } catch {
      // Said where it failed.
      return false
    }
  }

  const share = (keys: Key[]) =>
    new Promise<boolean>((done) => {
      setAsking({ kind: 'share', keys, done })
    })

  async function add(names: string[], to: Place) {
    const now = (await vault.refetch()).data
    const keys = (now?.items ?? []).filter(({ name }) => names.includes(name))

    if (keys.length < names.length) {
      toast.error(t('Could not add the key to the project'))

      return false
    }

    return to === 'shared' ? share(keys) : put(keys, 'own', true)
  }

  return (
    <div className="project-home-stack">
      <p className="project-home-note">
        {t('Keys and passwords this project’s work may use. The value never shows in the chat.')}
      </p>
      {sharing && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setAdding('one')}>
            <Plus aria-hidden className="size-4" />
            {t('Add key')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setAdding('several')}>
            {t('Paste several')}
          </Button>
        </div>
      )}
      {sharing && adding && (
        <AddKeys
          key={adding}
          userId={userId}
          mode={adding}
          outside={data.items.filter(
            (item) => !item.added && !sharing.items.some(({ id }) => id === item.id),
          )}
          saving={saving}
          onAdd={add}
          onClose={() => setAdding(null)}
        />
      )}
      {vault.isPending && (
        <p className="project-home-note" role="status">
          {t('Loading…')}
        </p>
      )}
      {vault.isError && (
        <div role="alert">
          <p className="project-home-note">{t('Could not load your Vault items.')}</p>
          <Button size="sm" variant="ghost" onClick={() => void vault.refetch()}>
            {t('Try again')}
          </Button>
        </div>
      )}
      {sharing && (
        <Shared
          sharing={sharing}
          saving={saving}
          onSwitch={(key, on) => void put([key], 'shared', on)}
          onAllow={(key) => void share([key])}
          onRemove={(key) => setAsking({ kind: 'remove', key })}
        />
      )}
      {data && (
        <section>
          <h3>{t('Only mine')}</h3>
          {!data.before && (
            <p className="project-home-note">{t('Only you use them, even in a team project.')}</p>
          )}
          <Own
            vault={data}
            saving={saving}
            onKeepAll={() => choose.mutate(data.items.map(({ id }) => id))}
            onSwitch={(key, on) => {
              if (sharing) void put([key], 'own', on)
              else
                choose.mutate(
                  data.items
                    .filter((item) => (item.id === key.id ? on : item.on))
                    .map(({ id }) => id),
                )
            }}
            onRemove={sharing ? (key) => setAsking({ kind: 'remove', key }) : undefined}
          />
        </section>
      )}
      {data && !data.before && offered && (
        <CloudKeysAuto
          userId={userId}
          projectId={projectId}
          names={[
            ...data.items.filter(({ on }) => on),
            ...(sharing?.items ?? []).filter(({ mine, on }) => mine && on),
          ].map(({ name }) => name)}
        />
      )}
      <p className="project-home-note">
        {t('A key only works on the computers it is shared with in the Vault.')}{' '}
        <button
          type="button"
          className="project-home-link"
          onClick={(event) =>
            requestSettingsSection('account.vault', undefined, event.currentTarget)
          }
        >
          {t('Open the Vault')}
        </button>
      </p>
      {sharing && asking && (
        <Ask
          asking={asking}
          audience={sharing.audience}
          onYes={async () => {
            if (asking.kind === 'share')
              asking.done(await put(asking.keys, 'shared', true, sharing.audience.version))
            else await put([asking.key], 'none', false)
          }}
          // Also called after a yes, when `done` has its answer already.
          onClose={() => {
            setAsking(null)
            if (asking.kind === 'share') asking.done(false)
          }}
        />
      )}
    </div>
  )
}

function Ask({
  asking,
  audience,
  onYes,
  onClose,
}: {
  asking: Asking
  audience: ProjectVaultSharing['audience']
  onYes: () => Promise<void>
  onClose: () => void
}) {
  const removing = asking.kind === 'remove'
  const names = removing ? asking.key.name : inWords(asking.keys.map(({ name }) => name))

  return (
    <ConfirmDialog
      open
      title={
        removing
          ? t('Take {name} out of the project?', { name: names })
          : t('Share {name} with the project?', { name: names })
      }
      description={
        removing ? (
          t(
            'It stays in your Vault. If an Agent has it open, it goes in seconds, or within 10 minutes if that computer is offline.',
          )
        ) : (
          <>
            <span className="block">
              {audience.team
                ? t('Everyone in the team can use it, and so can whoever joins later.')
                : t('Who can use it: {names}.', { names: inWords(audience.people) })}
            </span>
            <span className="mt-2 block">
              {t('They see its name and that it is yours. Their Agents can work with its value.')}
            </span>
          </>
        )
      }
      confirmLabel={removing ? t('Remove') : t('Share')}
      onConfirm={onYes}
      onClose={onClose}
    />
  )
}
