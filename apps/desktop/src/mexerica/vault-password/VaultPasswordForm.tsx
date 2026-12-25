// Creating or changing the Vault password (MEP-1017). The person's own password comes first, with
// a meter and an example; a key the app makes, stronger, is the other way. The password opens the
// whole Vault, and forgetting it with no device left loses what is in it: both are said here.
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import { MIN_PASSWORD_LENGTH, passwordStrength, strongEnough } from './strength'

import type { VaultPasswordKind } from './contract'

const LABELS = () => [t('Too short'), t('Weak'), t('Fair'), t('Good'), t('Strong')]
const BAR = ['bg-error', 'bg-error', 'bg-warning', 'bg-success', 'bg-success']

function Meter({ password }: { password: string }) {
  const score = passwordStrength(password)

  return (
    <div className="mt-2" aria-live="polite">
      <div className="flex gap-1">
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            className={`h-1 flex-1 rounded ${score >= step ? BAR[score] : 'bg-line-control'}`}
          />
        ))}
      </div>
      <p className="mt-1 text-[12px] text-tertiary">{LABELS()[score]}</p>
    </div>
  )
}

export function VaultPasswordForm({
  changing,
  onDone,
  onCancel,
}: {
  changing: boolean
  onDone: () => void
  onCancel: () => void
}) {
  const [kind, setKind] = useState<VaultPasswordKind>('password')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [generated, setGenerated] = useState('')
  const [kept, setKept] = useState(false)
  const [fresh, setFresh] = useState(false)
  const save = useMutation({
    mutationFn: () =>
      window.api.vaultPasswordCreate(kind, kind === 'password' ? password : generated, fresh),
    onSuccess: () => {
      toast.success(changing ? t('Vault password changed.') : t('Vault password created.'))
      onDone()
    },
    onError: (err) => toast.apiError(t('Could not save the vault password'), err),
  })
  const makeKey = useMutation({
    mutationFn: () => window.api.vaultPasswordNewKey(),
    onError: () => toast.error(t('Something went wrong. Try again.')),
    onSuccess: (key) => {
      setGenerated(key)
      setKept(false)
      setKind('generated')
    },
  })
  const ready =
    kind === 'password' ? strongEnough(password) && password === again : Boolean(generated) && kept

  return (
    <div className="space-y-3">
      <p className="text-[12.5px] text-tertiary">
        {t(
          'The vault password opens everything in your vault. Keep it safe: if you forget it and lose all your devices, what is in the vault cannot be recovered.',
        )}
      </p>
      {kind === 'password' ? (
        <>
          <label className="block text-[12.5px] text-main">
            {t('Vault password')}
            <input
              type="password"
              autoComplete="new-password"
              className={`${inputClasses} mt-1`}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <Meter password={password} />
          <p className="text-[12px] text-tertiary">
            {t(
              'Use at least {count} characters. A phrase is easy to remember, for example: {example}',
              {
                count: String(MIN_PASSWORD_LENGTH),
                example: t('coffee on the porch at seven'),
              },
            )}
          </p>
          <label className="block text-[12.5px] text-main">
            {t('Type it again')}
            <input
              type="password"
              autoComplete="new-password"
              className={`${inputClasses} mt-1`}
              value={again}
              onChange={(e) => setAgain(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="text-[12.5px] text-secondary underline"
            disabled={makeKey.isPending}
            onClick={() => makeKey.mutate()}
          >
            {t('Use a generated key instead (more secure)')}
          </button>
        </>
      ) : (
        <>
          <p className="text-[12.5px] text-main">
            {t('Your vault key. Save it in a password manager or write it down:')}
          </p>
          <p className="select-all font-mono text-[15px] text-main">{generated}</p>
          <label className="flex items-center gap-2 text-[12.5px] text-main">
            <Checkbox checked={kept} onCheckedChange={(checked) => setKept(checked)} />
            {t('I saved this key')}
          </label>
          <button
            type="button"
            className="text-[12.5px] text-secondary underline"
            onClick={() => setKind('password')}
          >
            {t('Create my own password instead')}
          </button>
        </>
      )}
      {changing && (
        <label className="flex items-center gap-2 text-[12.5px] text-main">
          <Checkbox checked={fresh} onCheckedChange={(checked) => setFresh(checked)} />
          {t('Someone may have seen my old password')}
        </label>
      )}
      <div className="flex gap-2 pt-1">
        <Button
          type="button"
          size="sm"
          disabled={!ready || save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending ? t('Saving…') : changing ? t('Change password') : t('Create password')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={save.isPending}
          onClick={onCancel}
        >
          {t('Cancel')}
        </Button>
      </div>
    </div>
  )
}
