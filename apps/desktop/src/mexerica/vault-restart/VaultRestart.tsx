// Starting the Vault again (MEP-539): offered only when the server announces it and this computer
// is not in the Vault. The person reads what is lost before confirming who they are again; the
// challenge, the receipt and the new key stay in the main process.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { inputClasses } from '../../views/settings/styles'
import { vaultCard } from '../../views/settings/VaultDevices'

import type { RestartDone, RestartMethod, RestartProgress, RestartStep } from './contract'

const METHODS: { method: RestartMethod; label: () => string }[] = [
  { method: 'password', label: () => t('Password') },
  { method: 'google', label: () => t('Google') },
  { method: 'apple', label: () => t('Apple') },
  { method: 'oidc', label: () => t('Single sign-on') },
]

type Stage =
  | { at: 'offer' }
  | { at: 'warn' }
  | { at: 'method' }
  | { at: 'prove'; progress: RestartProgress }
  | { at: 'done'; done: RestartDone }

/** What a retired device is told, when its sign-in outlived the restart. */
export function VaultRestartNotice({ userId }: { userId: string }) {
  const notice = useQuery({
    queryKey: [...queryKeys.vault(userId), 'restart-notice'],
    queryFn: () => window.api.vaultRestartNotice(),
  })

  if (!notice.data?.retiredHere) return null

  return (
    <div className={`${vaultCard} mb-6`}>
      <p className="text-[13px] text-main">
        {t('Your Vault was started again on another device. This computer is no longer in it.')}
      </p>
      <p className="mt-1 text-[12.5px] text-tertiary">
        {t(
          'Its earlier items stay stored but no longer open. Add this computer again to use the Vault here.',
        )}
      </p>
    </div>
  )
}

/** The way back for someone with no device left in their Vault. */
export function VaultRestart({ userId }: { userId: string }) {
  const queryClient = useQueryClient()
  const available = useQuery({
    queryKey: [...queryKeys.vault(userId), 'restart-available'],
    queryFn: async () => {
      // A restart whose answer was lost finishes here, with the key this computer kept for it.
      if (await window.api.vaultRestartRecover())
        void queryClient.invalidateQueries({ queryKey: queryKeys.vault(userId) })

      return window.api.vaultRestartAvailable()
    },
  })
  const [stage, setStage] = useState<Stage>({ at: 'offer' })
  const [understood, setUnderstood] = useState(false)
  const [endOthers, setEndOthers] = useState(true)
  const [value, setValue] = useState('')
  const run = useMutation({
    mutationFn: (step: () => Promise<Stage>) => step(),
    onSuccess: (next) => {
      setValue('')
      setStage(next)
      if (next.at === 'done')
        void queryClient.invalidateQueries({ queryKey: queryKeys.vault(userId) })
    },
    onError: (err) => toast.apiError(t('Could not start your Vault again'), err),
  })
  const proving = (progress: RestartProgress): Stage => ({ at: 'prove', progress })
  const finish = () =>
    run.mutate(async () => ({ at: 'done', done: await window.api.vaultRestartFinish(endOthers) }))
  const cancel = () => {
    void window.api.vaultRestartCancel()
    setUnderstood(false)
    setEndOthers(true)
    setStage({ at: 'offer' })
  }

  if (!available.data) return null
  if (stage.at === 'offer')
    return (
      <div className={`${vaultCard} mb-6`}>
        <p className="text-[13px] text-main">{t('No device left in your Vault?')}</p>
        <p className="mt-1 text-[12.5px] text-tertiary">
          {t('You can start a new, empty Vault after confirming who you are again.')}
        </p>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="mt-3"
          onClick={() => setStage({ at: 'warn' })}
        >
          {t('Start the Vault again')}
        </Button>
      </div>
    )
  if (stage.at === 'warn')
    return (
      <div className={`${vaultCard} mb-6 space-y-2`}>
        <p className="text-[13px] font-medium text-main">{t('Before you start again')}</p>
        <ul className="list-disc space-y-1 pl-5 text-[12.5px] text-secondary">
          <li>{t('Your earlier items stay stored, but no device can open them any more.')}</li>
          <li>{t('Computers and Boxes that read your Vault lose access too.')}</li>
          <li>{t('Nothing comes back on its own: you share again what you need.')}</li>
        </ul>
        <label className="flex items-center gap-2 text-[12.5px] text-main">
          <Checkbox checked={endOthers} onCheckedChange={(checked) => setEndOthers(checked)} />
          {t('Sign out every other session of this account')}
        </label>
        <label className="flex items-center gap-2 text-[12.5px] text-main">
          <Checkbox checked={understood} onCheckedChange={(checked) => setUnderstood(checked)} />
          {t('I understand that my earlier items will not open again')}
        </label>
        <div className="flex gap-2 pt-1">
          <Button
            type="button"
            size="sm"
            disabled={!understood}
            onClick={() => setStage({ at: 'method' })}
          >
            {t('Continue')}
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={cancel}>
            {t('Cancel')}
          </Button>
        </div>
      </div>
    )
  if (stage.at === 'method')
    return (
      <div className={`${vaultCard} mb-6`}>
        <p className="text-[13px] font-medium text-main">{t('Confirm who you are')}</p>
        <p className="mt-1 text-[12.5px] text-tertiary">
          {t(
            'Use a way you sign in to this account. Choosing an account is not enough: you sign in again now.',
          )}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {METHODS.map(({ method, label }) => (
            <Button
              key={method}
              type="button"
              size="sm"
              variant="secondary"
              disabled={run.isPending}
              onClick={() =>
                run.mutate(async () => proving(await window.api.vaultRestartStart(method)))
              }
            >
              {label()}
            </Button>
          ))}
          <Button type="button" size="sm" variant="secondary" onClick={cancel}>
            {t('Cancel')}
          </Button>
        </div>
      </div>
    )
  if (stage.at === 'done')
    return (
      <div className={`${vaultCard} mb-6`}>
        <p className="text-[13px] text-main">
          {t('Your Vault was started again on this computer.')}
        </p>
        <p className="mt-1 text-[12.5px] text-tertiary">
          {stage.done.sessionsEnded
            ? t('{count} other sessions were signed out. You are still signed in here.', {
                count: stage.done.sessionsEnded,
              })
            : t('No other session was signed out. You are still signed in here.')}
        </p>
      </div>
    )

  const step = stage.progress.steps[0]

  if (!step)
    return (
      <div className={`${vaultCard} mb-6`}>
        <p className="text-[13px] text-main">
          {t('Confirmed. Start the new Vault on this computer.')}
        </p>
        <div className="mt-3 flex gap-2">
          <Button type="button" size="sm" disabled={run.isPending} onClick={finish}>
            {t('Start the Vault again')}
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={cancel}>
            {t('Cancel')}
          </Button>
        </div>
      </div>
    )

  return (
    <StepForm
      step={step}
      value={value}
      busy={run.isPending}
      onChange={setValue}
      onCancel={cancel}
      onEmail={() =>
        run.mutate(async () => {
          await window.api.vaultRestartEmailCode()
          toast.success(t('We sent a code to your email.'))

          return stage
        })
      }
      onSubmit={() =>
        run.mutate(async () =>
          proving(
            await window.api.vaultRestartAnswer(
              step === 'social'
                ? {}
                : {
                    [step === 'password' ? 'password' : step === 'mfa' ? 'mfaCode' : 'emailCode']:
                      value,
                  },
            ),
          ),
        )
      }
    />
  )
}

function StepForm(props: {
  step: RestartStep
  value: string
  busy: boolean
  onChange: (value: string) => void
  onSubmit: () => void
  onEmail: () => void
  onCancel: () => void
}) {
  const { step, value, busy } = props
  const prompt = {
    password: t('Enter your password.'),
    social: t('Finish signing in in your browser, then come back here.'),
    email_code: t('Your sign-in was not recent. Enter the code we email you.'),
    mfa: t('Enter the code from your authenticator app, or a recovery code.'),
  }[step]

  return (
    <form
      className={`${vaultCard} mb-6 space-y-3`}
      onSubmit={(e) => {
        e.preventDefault()
        props.onSubmit()
      }}
    >
      <p className="text-[13px] text-main">{prompt}</p>
      {step !== 'social' && (
        <input
          className={inputClasses}
          type={step === 'password' ? 'password' : 'text'}
          autoComplete={step === 'password' ? 'current-password' : 'one-time-code'}
          value={value}
          autoFocus
          onChange={(e) => props.onChange(e.target.value)}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy || (step !== 'social' && !value)}>
          {step === 'social' ? t('I signed in') : t('Continue')}
        </Button>
        {step === 'email_code' && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={props.onEmail}
          >
            {t('Email me a code')}
          </Button>
        )}
        <Button type="button" size="sm" variant="secondary" onClick={props.onCancel}>
          {t('Cancel')}
        </Button>
      </div>
    </form>
  )
}
