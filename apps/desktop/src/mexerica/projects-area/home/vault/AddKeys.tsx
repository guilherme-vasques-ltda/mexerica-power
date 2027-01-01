// Puts keys in the project: one already in the person's Vault, a new one, or several pasted at once
// (MEP-3041). A key is saved in the Vault first, and only then used in the project.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../../../api'
import { Button } from '../../../../components/ui/button'
import { AppSelect } from '../../../../components/ui/select'
import { toast } from '../../../../components/ui/toast'
import { t } from '../../../../i18n'
import { queryKeys } from '../../../../lib/query/keys'
import { vaultItemsQuery, vaultStatusQuery } from '../../../../lib/query/vault'
import { inputClasses } from '../../../../views/settings/styles'
import { vaultCard } from '../../../../views/settings/VaultDevices'
import { VaultItemForm } from '../../../../views/settings/VaultItems'
import { VaultSharePicker } from '../../../../views/settings/VaultSharePicker'
import { errorLine } from '../../../serverErrors'
import { isVaultConfirmDeclined } from '../../../vault-confirm-contract'
import { personalReaders } from '../../../vault-readers'

import { readPasted } from './pasted'

import type { VaultDevice } from '../../../../types/vault'

export type Place = 'own' | 'shared'
type Key = { id: string; name: string }

type Props = {
  userId: string
  mode: 'one' | 'several'
  /** Keys of the person's Vault that are not in the project. */
  outside: Key[]
  saving: boolean
  /** Names just saved, or ids already there. Answers whether they are in the project. */
  onAdd: (names: string[], place: Place) => Promise<boolean>
  onClose: () => void
}

export function AddKeys(props: Props) {
  const { userId, mode, onClose } = props
  const status = useQuery(vaultStatusQuery(userId))
  const devices = status.data?.devices ?? []
  const mine = devices.find((device) => device.id === status.data?.thisDeviceId)
  const [place, setPlace] = useState<Place>('own')

  return (
    <section aria-label={mode === 'one' ? t('Add key') : t('Paste several')}>
      <div className={`${vaultCard} grid gap-3`}>
        <div className="grid gap-1">
          <span className="project-home-note">{t('Who can use it')}</span>
          <AppSelect
            ariaLabel={t('Who can use it')}
            value={place}
            onValueChange={(next) => setPlace(next === 'shared' ? 'shared' : 'own')}
            options={[
              { value: 'own', label: t('Only me') },
              { value: 'shared', label: t('Everyone who sees the project') },
            ]}
          />
        </div>
        {mode === 'one' && <Existing {...props} place={place} />}
        {status.isPending && <p className="project-home-note">{t('Loading…')}</p>}
        {!status.isPending && mine?.state !== 'enrolled' && (
          <div className="grid justify-items-start gap-2">
            <p className="project-home-note">
              {t('To save a new key, add this computer to your Vault first.')}
            </p>
            <Button type="button" size="sm" variant="secondary" onClick={onClose}>
              {t('Close')}
            </Button>
          </div>
        )}
      </div>
      {mine?.state === 'enrolled' &&
        (mode === 'one' ? (
          <VaultItemForm
            userId={userId}
            thisDeviceId={mine.id}
            devices={devices}
            onlyNew
            onSaved={(name) => void props.onAdd([name], place).then((done) => done && onClose())}
            onCancel={onClose}
          />
        ) : (
          <Several {...props} place={place} thisDeviceId={mine.id} devices={devices} />
        ))}
    </section>
  )
}

function Existing({ outside, saving, place, onAdd, onClose }: Props & { place: Place }) {
  const [name, setName] = useState('')

  if (outside.length === 0) return null

  return (
    <div className="grid gap-1">
      <span className="project-home-note">{t('Already in your Vault')}</span>
      <div className="flex gap-2">
        <AppSelect
          className="min-w-0 flex-1"
          ariaLabel={t('Already in your Vault')}
          value={name}
          onValueChange={setName}
          options={outside.map((key) => ({ value: key.name, label: key.name }))}
        />
        <Button
          type="button"
          disabled={!name || saving}
          onClick={() => void onAdd([name], place).then((done) => done && onClose())}
        >
          {t('Add')}
        </Button>
      </div>
    </div>
  )
}

function Several({
  userId,
  place,
  thisDeviceId,
  devices,
  onAdd,
  onClose,
}: Props & { place: Place; thisDeviceId: string; devices: VaultDevice[] }) {
  const queryClient = useQueryClient()
  const known = useQuery(vaultItemsQuery(userId))
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState([thisDeviceId])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<{ name: string; why: string }[]>([])
  const { keys, repeated, unread } = readPasted(text)
  const inVault = new Set(known.data?.map((item) => item.name))
  const fresh = keys.filter(({ name }) => !inVault.has(name))
  const taken = keys.filter(({ name }) => inVault.has(name))

  async function save() {
    const saved: string[] = []
    const refused: typeof failed = []

    setBusy(true)
    setFailed([])
    for (const { name, value } of fresh) {
      try {
        // No earlier version is named, so the Vault refuses a name it already has.
        await api.vaultSet(name, value, chosen, null)
        saved.push(name)
      } catch (error) {
        if (isVaultConfirmDeclined(error)) break
        refused.push({ name, why: errorLine(error) })
      }
    }
    await queryClient.invalidateQueries({ queryKey: queryKeys.vaultItems(userId) })
    const placed = saved.length > 0 && (await onAdd(saved, place))

    setBusy(false)
    setFailed(refused)
    if (placed) toast.success(t('Keys added to the project'))
    if (placed && saved.length === fresh.length) onClose()
  }

  return (
    <form
      className={`${vaultCard} grid gap-2`}
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <textarea
        aria-label={t('Keys, one per line')}
        className={`${inputClasses} h-32 py-2 font-mono`}
        placeholder={t('NAME=value, one per line')}
        value={text}
        autoFocus
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => setText(event.target.value)}
      />
      <div role="status" className="grid gap-1">
        {fresh.length > 0 && (
          <p className="project-home-note break-all">
            {t('To add: {names}', { names: fresh.map(({ name }) => name).join(', ') })}
          </p>
        )}
        {taken.length > 0 && (
          <p className="project-home-note break-all">
            {t('Already in your Vault, and not changed: {names}', {
              names: taken.map(({ name }) => name).join(', '),
            })}
          </p>
        )}
        {repeated.length > 0 && (
          <p className="project-home-note break-all">
            {t('Repeated in the text, and left out: {names}', { names: repeated.join(', ') })}
          </p>
        )}
        {unread.length > 0 && (
          <p className="project-home-note">
            {t('Lines left out, not in the form NAME=value: {lines}', { lines: unread.join(', ') })}
          </p>
        )}
        {failed.map(({ name, why }) => (
          <p key={name} className="text-error break-all">
            {t('{name} was not saved: {why}', { name, why })}
          </p>
        ))}
      </div>
      <div>
        <p className="mb-1 text-[12px] text-tertiary">{t('Shared with')}</p>
        <VaultSharePicker
          variant="field"
          devices={devices}
          thisDeviceId={thisDeviceId}
          chosen={chosen}
          shared={[]}
          onChange={setChosen}
          onReplaceValue={() => undefined}
        />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={
            busy ||
            known.isPending ||
            fresh.length === 0 ||
            !personalReaders(devices, chosen, thisDeviceId).length
          }
        >
          {t('Save')}
        </Button>
      </div>
    </form>
  )
}
