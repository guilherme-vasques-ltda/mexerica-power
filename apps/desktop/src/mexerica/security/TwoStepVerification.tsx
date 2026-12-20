import { useCallback, useEffect, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { MfaCodeDialog } from '../../components/MfaCodeDialog'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { passkeyFailureText } from '../../lib/passkeyFailure'
import { resumeTwoFactorAfterSignIn } from '../../views/settings/resumeTwoFactor'
import { TotpSetup } from '../../views/settings/TotpSetup'
import { canTurnOnTwoFactor } from '../../views/settings/twoFactorAvailability'
import { RecoveryCodes } from '../../views/settings/TwoFactorSection'

import { PasskeysBlock } from './PasskeysBlock'
import { SecurityBlock } from './SecurityList'
import { TwoStepNotice, TwoStepRows } from './TwoStepRows'
import { unavailableText } from './twoStepText'

import type { MfaSetup, MfaStatus } from '../../types'
import type { Passkey } from './PasskeysBlock'

type View =
  | { state: 'loading' }
  | { state: 'ready'; status: MfaStatus }
  | { state: 'setup'; setup: MfaSetup }
  /** Shown once, right after turning it on or replacing them. */
  | { state: 'codes'; codes: string[] }
  // Turning it on takes a recent sign-in, so a stolen session cannot.
  | { state: 'signInAgain' }
  // A server from before two-step verification has no such route.
  | { state: 'unavailable' }
  | { state: 'failed' }

type Confirming = { kind: 'disable' } | { kind: 'codes' } | { kind: 'passkey'; passkey: Passkey }

/** What each confirmation asks, by what it confirms. */
const CONFIRM = {
  disable: () => ({
    title: t('Turn off two-factor authentication'),
    description: t('Sign-in will no longer ask for a code. Enter one to confirm.'),
    submit: t('Turn off'),
  }),
  codes: () => ({
    title: t('Replace your recovery codes'),
    description: t('Your current recovery codes will stop working. Enter a code to confirm.'),
    submit: t('Replace codes'),
  }),
  passkey: () => ({
    title: t('Remove passkey'),
    description: t('This passkey will no longer work for this account. Enter a code to confirm.'),
    submit: t('Remove'),
  }),
}

/**
 * The second step after signing in, and passkeys. Same server calls as the two-factor
 * section it replaces on this screen, laid out as rows.
 */
export function TwoStepVerification({ onSignOut }: { onSignOut: () => void }) {
  const [view, setView] = useState<View>({ state: 'loading' })
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<Confirming | null>(null)
  // Set when starting setup is refused for lack of secret storage, whatever the status said.
  const [storageMissing, setStorageMissing] = useState(false)

  const refresh = useCallback(() => {
    void api
      .atlasGetMfaStatus()
      .then((status) => setView({ state: 'ready', status }))
      .catch((err: unknown) => {
        const { code } = parseAtlasError(err)

        if (code === 'route_not_found') return setView({ state: 'unavailable' })
        if (code === 'session_required') return setView({ state: 'signInAgain' })
        setView({ state: 'failed' })
        toast.apiError(t('Could not load two-factor authentication'), err)
      })
  }, [])

  useEffect(refresh, [refresh])

  async function startSetup() {
    setBusy(true)
    try {
      setView({ state: 'setup', setup: await api.atlasStartMfaSetup() })
    } catch (err) {
      const { code } = parseAtlasError(err)
      const failed = t('Could not start setting up two-factor authentication')

      if (code === 'reauth_required' || code === 'session_required')
        setView({ state: 'signInAgain' })
      else if (code === 'credential_key_unavailable') {
        setStorageMissing(true)
        toast.error(failed, unavailableText())
      } else toast.apiError(failed, err)
    } finally {
      setBusy(false)
    }
  }

  async function addPasskey() {
    setBusy(true)
    try {
      await api.atlasAddPasskey()
      toast.success(t('Passkey added'))
      refresh()
    } catch (err) {
      toast.apiError(t('Could not add the passkey'), err, {
        fallback: passkeyFailureText(err) ?? t('Check your internet connection and try again.'),
      })
    } finally {
      setBusy(false)
    }
  }

  async function confirm(code: string) {
    if (confirming?.kind === 'disable') {
      await api.atlasDisableMfa(code)
      toast.success(t('Two-factor authentication is off'))
      refresh()
    } else if (confirming?.kind === 'codes') {
      setView({ state: 'codes', codes: await api.atlasNewMfaRecoveryCodes(code) })
    } else if (confirming?.kind === 'passkey') {
      await api.atlasRemovePasskey(confirming.passkey.id, code)
      refresh()
    }
    setConfirming(null)
  }

  const status = view.state === 'ready' ? view.status : null
  const asking = confirming ? CONFIRM[confirming.kind]() : null

  return (
    <>
      <SecurityBlock
        title={t('Two-step verification')}
        description={t(
          'A second step after you sign in, so a stolen email or account is not enough.',
        )}
        plain={view.state === 'setup' || view.state === 'codes'}
      >
        {view.state === 'setup' && (
          <TotpSetup
            setup={view.setup}
            onEnabled={(codes) => setView({ state: 'codes', codes })}
            onCancel={refresh}
          />
        )}
        {view.state === 'codes' && <RecoveryCodes codes={view.codes} onDone={refresh} />}
        {status ? (
          <TwoStepRows
            status={status}
            canTurnOn={canTurnOnTwoFactor(status, storageMissing)}
            busy={busy}
            onTurnOn={() => void startSetup()}
            onConfirm={(kind) => setConfirming({ kind })}
          />
        ) : (
          <TwoStepNotice
            state={view.state}
            onRetry={refresh}
            onSignInAgain={() => {
              resumeTwoFactorAfterSignIn()
              onSignOut()
            }}
          />
        )}
      </SecurityBlock>
      {status?.passkeys && (
        <PasskeysBlock
          passkeys={status.passkeys}
          enabled={status.enabled}
          busy={busy}
          onAdd={() => void addPasskey()}
          onRemove={(passkey) => setConfirming({ kind: 'passkey', passkey })}
        />
      )}
      <MfaCodeDialog
        open={asking !== null}
        title={asking?.title ?? ''}
        description={asking?.description ?? ''}
        submitLabel={asking?.submit ?? ''}
        onSubmit={confirm}
        onClose={() => setConfirming(null)}
      />
    </>
  )
}
