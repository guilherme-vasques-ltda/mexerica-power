import { Button } from '../../../../components/ui/button'
import { t } from '../../../../i18n'

import { inWords } from './in-words'
import { KeyRow } from './KeyRow'

import type {
  ProjectVault,
  ProjectVaultSharing,
} from '../../../../../shared/mexerica/project-vault'

export type Key = { id: string; name: string }

export function Shared({
  sharing: { items },
  saving,
  onSwitch,
  onAllow,
  onRemove,
}: {
  sharing: ProjectVaultSharing
  saving: boolean
  onSwitch: (key: Key, on: boolean) => void
  onAllow: (key: Key) => void
  onRemove: (key: Key) => void
}) {
  return (
    <section>
      <h3>{t('Shared')}</h3>
      <p className="project-home-note">{t('Whoever sees the project can use them.')}</p>
      {items.length > 0 && (
        <ul className="project-home-rows">
          {items.map((key) =>
            key.mine ? (
              <KeyRow
                key={key.id}
                name={key.name}
                on={key.on}
                saving={saving}
                onSwitch={(on) => onSwitch(key, on)}
                onRemove={() => onRemove(key)}
              >
                {key.on && key.waiting.length > 0 && (
                  <small>
                    {t('Cannot use it yet: {names}.', { names: inWords(key.waiting) })}{' '}
                    <button
                      type="button"
                      className="project-home-link"
                      disabled={saving}
                      onClick={() => onAllow(key)}
                    >
                      {t('Allow')}
                    </button>
                  </small>
                )}
              </KeyRow>
            ) : (
              <KeyRow
                key={key.id}
                name={key.name}
                on={key.on}
                detail={t('Shared by {name}', { name: key.ownerName })}
                saving={saving}
              />
            ),
          )}
        </ul>
      )}
    </section>
  )
}

export function Own({
  vault: { items, before, opened, sharing },
  saving,
  onKeepAll,
  onSwitch,
  onRemove,
}: {
  vault: ProjectVault
  saving: boolean
  onKeepAll: () => void
  onSwitch: (key: Key, on: boolean) => void
  onRemove?: (key: Key) => void
}) {
  const shared = new Set(sharing?.items.map(({ id }) => id))
  // A server from before sharing has no list of its own: every key is there, on or off.
  const listed = sharing ? items.filter(({ id, added }) => added && !shared.has(id)) : items

  return (
    <>
      {items.length === 0 && (
        <p className="project-home-note">{t('You have no keys in the Vault yet.')}</p>
      )}
      {before && items.length > 0 && (
        <div role="status" className="grid justify-items-start gap-2">
          <p className="project-home-note">
            {t(
              'You have not chosen yet, so this project uses every key you share with the computer, as before. Other people in the project can use them too, when they ask an Agent. Once you choose, only the keys turned on are used, and only by you.',
            )}
          </p>
          <Button size="sm" variant="secondary" disabled={saving} onClick={onKeepAll}>
            {t('Keep them all, only for me')}
          </Button>
        </div>
      )}
      {opened && (
        <p className="project-home-note" role="status">
          {t(
            'Other people can see this project now, so it stopped using your keys. Turn on the ones it may use.',
          )}
        </p>
      )}
      {listed.length > 0 && (
        <ul className="project-home-rows">
          {listed.map((key) => (
            <KeyRow
              key={key.id}
              name={key.name}
              on={key.on}
              saving={saving}
              onSwitch={(on) => onSwitch(key, on)}
              onRemove={onRemove && (() => onRemove(key))}
            />
          ))}
        </ul>
      )}
    </>
  )
}
