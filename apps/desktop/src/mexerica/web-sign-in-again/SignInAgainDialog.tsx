import { useRef, useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { CODE_LENGTH, completesCode } from '../../lib/codeEntry'
import { LoginCodeStep } from '../../views/LoginCodeStep'

/**
 * Signs the same person in again with a code to their own email, over the page as it is, so what
 * waited on it goes on where it was.
 */
export function SignInAgainDialog({
  onDone,
  onClose,
}: {
  onDone: () => void
  onClose: () => void
}) {
  const email = useCurrentUser()?.email ?? ''
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'send' | 'verify' | null>(null)
  const working = useRef(false)
  const field = useRef<HTMLInputElement>(null)

  async function run(step: 'send' | 'verify', failure: string, work: () => Promise<void>) {
    if (working.current) return
    working.current = true
    setBusy(step)
    try {
      await work()
    } catch (cause) {
      toast.apiError(failure, cause, {
        fallback: t('Check your internet connection and try again.'),
      })
      field.current?.select()
    } finally {
      working.current = false
      setBusy(null)
    }
  }
  const send = () =>
    run('send', t('Failed to send code'), async () => {
      await api.authEmailRequestCode(email)
      setCode('')
      setSent(true)
      requestAnimationFrame(() => field.current?.focus())
    })
  const verify = (value: string) =>
    run('verify', t('Sign-in failed'), async () => {
      if (value.length !== CODE_LENGTH) return
      await api.authEmailVerifyCode(email, value)
      onDone()
    })

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Confirm it’s you')}
      description={
        sent
          ? undefined
          : t('We’ll send a code to {email}. Enter it and the connection continues.', { email })
      }
      appearance="prompt"
      width={400}
      closeOnBackdrop={false}
      layer="stepUp"
    >
      <div className="px-5 pt-1 pb-5">
        {sent ? (
          <LoginCodeStep
            email={email}
            code={code}
            busy={busy}
            codeRef={field}
            onEnterCode={(next) => {
              setCode(next)
              if (completesCode(code, next)) void verify(next)
            }}
            onVerify={() => void verify(code)}
            onResend={() => void send()}
          />
        ) : (
          <Button
            type="button"
            size="lg"
            className="w-full"
            autoFocus
            disabled={!email || busy !== null}
            onClick={() => void send()}
          >
            {busy === 'send' ? t('Sending code…') : t('Send code')}
          </Button>
        )}
      </div>
    </Modal>
  )
}
