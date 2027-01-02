// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { api } from '../api'
import { codeInputClasses } from '../components/CodeInput'
import { Button } from '../components/ui/button'
import { useErrorShake } from '../hooks/useErrorShake'
import { useStableCallback } from '../hooks/useStableCallback'
import { useTextSwap } from '../hooks/useTextSwap'
import { useTheme } from '../hooks/useTheme'
import { t } from '../i18n'
import { CODE_LENGTH, completesCode, singleFlight } from '../lib/codeEntry'
import { signInEmailError } from '../lib/emailDomain'
import { cssDurationMs, prefersReducedMotion } from '../lib/motion'
import { mfaChallenge } from '../lib/stepUp'
import { BRAND_NAME } from '../mexerica/brand'
import { brandLogo } from '../mexerica/brandAssets'
import { MadeInBrazilFooter } from '../mexerica/MadeInBrazilFooter'
import { useSignInNotices } from '../mexerica/sign-in/useSignInNotices'
import { pendingWebMfa } from '../mexerica/webSignIn'

import { LoginAccounts } from './LoginAccounts'
import { LoginApiEndpoint, LoginServerMenu } from './LoginApiEndpoint'
import { LoginAside } from './LoginAside'
import { LoginCodeStep } from './LoginCodeStep'
import { LoginLanguageMenu } from './LoginLanguageMenu'
import { LoginMfaStep } from './LoginMfaStep'
import { LoginSocialButtons } from './LoginSocialButtons'
import { useLoginServer } from './useLoginServer'

import type { AccountSummary, UserInfo } from '../types'

type Method = 'email' | 'oauth'

type Props = {
  onLogin: (user: UserInfo, method: Method, mfa: boolean) => void
  /** Other accounts signed in on this computer, to continue as one. */
  accounts?: AccountSummary[]
  /** Why this screen is shown, e.g. an account that must sign in again. */
  notice?: string
  /** Signing in to one more account: back to the workspace without it. */
  onCancel?: () => void
  /** Switching from onboarding: plain sign-in, and the account in use continues as Cancel does. */
  switching?: boolean
}

export function LoginView({ onLogin, accounts = [], notice, onCancel, switching }: Props) {
  const { resolved } = useTheme()
  const [mfa, setMfa] = useState<{ token: string; method: Method } | null>(pendingWebMfa)
  const [recipient, setRecipient] = useState('')
  const step = mfa ? 'mfa' : recipient ? 'code' : 'start'
  const attempt = useRef(0)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'send' | 'verify' | null>(null)
  const notices = useSignInNotices(busy !== null)
  const { ref: emailRef, shake: shakeEmail } = useErrorShake<HTMLInputElement>()
  const {
    ref: codeRef,
    shake: shakeCode,
    clear: clearCodeError,
  } = useErrorShake<HTMLInputElement>()
  const { ref: sendLabelRef, text: sendLabelText } = useTextSwap<HTMLSpanElement>(
    busy === 'send' && step === 'start' ? t('Sending code…') : t('Continue with email'),
  )
  const shownStep = useRef(step)
  const [serverChanges, setServerChanges] = useState(0)
  const server = useLoginServer(() => {
    back()
    setServerChanges((n) => n + 1)
  })

  function back() {
    attempt.current++
    setBusy(null)
    setMfa(null)
    setRecipient('')
    setCode('')
  }

  useEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    const field = step === 'code' ? codeRef : emailRef
    const timer = window.setTimeout(
      () => field.current?.focus(),
      prefersReducedMotion() ? 0 : cssDurationMs('--page-slide-dur', 250),
    )

    return () => window.clearTimeout(timer)
  }, [step, codeRef, emailRef])

  async function handleSendCode() {
    const address = step === 'code' ? recipient : email.trim()

    if (!address || busy) return
    const emailError = signInEmailError(address)

    if (emailError) {
      shakeEmail()
      notices.error(t('Invalid email'), emailError)

      return
    }
    const id = ++attempt.current

    setBusy('send')
    try {
      await api.authEmailRequestCode(address)
      if (id !== attempt.current) return
      setRecipient(address)
      setCode('')
      clearCodeError()
    } catch (e) {
      if (id !== attempt.current) return
      notices.apiError(t('Failed to send code'), e, {
        fallback: t('Check your internet connection and try again.'),
      })
    } finally {
      if (id === attempt.current) setBusy(null)
    }
  }

  async function handleVerifyCode(value: string) {
    if (!recipient || value.length !== CODE_LENGTH || busy) return
    setBusy('verify')
    try {
      const user = await api.authEmailVerifyCode(recipient, value)

      onLogin(user, 'email', false)
    } catch (e) {
      setBusy(null)
      if (askForMfa(e, 'email')) return
      notices.apiError(t('Sign-in failed'), e, {
        fallback: t('Check your internet connection and try again.'),
      })
      shakeCode()
      codeRef.current?.select()
    }
  }

  function askForMfa(e: unknown, method: Method): boolean {
    const token = mfaChallenge(e)

    if (!token) return false
    setMfa({ token, method })

    return true
  }

  const verifyLatest = useStableCallback(handleVerifyCode)
  const [verifyCode] = useState(() => singleFlight(verifyLatest))

  function enterCode(next: string) {
    clearCodeError()
    setCode(next)
    if (completesCode(code, next)) void verifyCode(next)
  }

  const addingAccount = Boolean(onCancel && !switching)
  let heading = t('Sign in or create your account')

  if (notice) heading = t('Sign in again')
  else if (addingAccount) heading = t('Add an account')

  const subtitle =
    notice ??
    (addingAccount
      ? t('You stay signed in to the others, and can switch back any time.')
      : t('No password needed. Pick how you want to start.'))

  const lockup = <img className="block h-9" src={brandLogo(resolved)} alt={BRAND_NAME} />

  return (
    <div className="titlebar-drag h-full flex flex-col login-surface lg:grid lg:grid-cols-[minmax(320px,420px)_1fr]">
      <LoginAside lockup={lockup} />

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-[52px] flex-shrink-0 items-center justify-end gap-2 pl-4 pr-[calc(var(--caption-reserve)+0.75rem)] pt-2">
          <LoginLanguageMenu />
          {step === 'start' && <LoginServerMenu server={server} />}
        </div>

        {/* Scrolls from the top, with my-auto centering when space allows, so a long account list never clips out of reach. */}
        <div className="flex flex-1 min-h-0 items-start justify-center overflow-y-auto px-8 py-8">
          <div className="my-auto flex w-full max-w-[380px] flex-col items-start text-left">
            <div className="mb-5 flex items-center gap-3 lg:hidden">
              <img
                src="/mexerica/login/mexeriquinha-feliz.png"
                alt=""
                className="size-10 shrink-0 object-contain"
              />
              {lockup}
            </div>
            <h1 className="mb-1.5 text-[22px] font-semibold leading-tight text-primary">
              {heading}
            </h1>
            <p className="mb-7 text-[13.5px] leading-relaxed text-secondary">{subtitle}</p>

            {step === 'start' && (
              <LoginAccounts accounts={accounts} onContinue={switching ? onCancel : undefined} />
            )}

            <div
              className="t-page-slide t-wizard-slide w-full"
              data-page={{ start: 1, code: 2, mfa: 3 }[step]}
            >
              <section className="t-page" data-page-id="1" inert={step !== 'start'}>
                <LoginSocialButtons
                  key={serverChanges}
                  onLogin={(user) => onLogin(user, 'oauth', false)}
                  onMfaRequired={(e) => askForMfa(e, 'oauth')}
                />
                <form
                  className="flex w-full flex-col gap-2.5"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void handleSendCode()
                  }}
                >
                  <input
                    type="email"
                    value={email}
                    disabled={busy !== null}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    ref={emailRef}
                    className={codeInputClasses}
                  />
                  <p className="text-[12px] leading-relaxed text-tertiary">
                    {t('Personal and work emails are welcome.')}
                  </p>
                  <Button
                    type="submit"
                    variant="secondary"
                    size="lg"
                    disabled={!email.trim() || busy !== null}
                    className="w-full titlebar-no-drag"
                  >
                    <span ref={sendLabelRef} className="t-text-swap">
                      {sendLabelText}
                    </span>
                  </Button>
                </form>
                <LoginApiEndpoint server={server} inputClassName={codeInputClasses} />
                {!onCancel && !notice && (
                  <p className="mt-6 text-[12px] leading-relaxed text-tertiary">
                    {t(
                      'Your Mexerica account is free. Next, you’ll connect an AI you already use to wake up Berga.',
                    )}
                  </p>
                )}
              </section>

              <section className="t-page" data-page-id="2" inert={step !== 'code'}>
                <LoginCodeStep
                  email={recipient}
                  code={code}
                  busy={step === 'code' ? busy : null}
                  codeRef={codeRef}
                  onEnterCode={enterCode}
                  onVerify={() => void verifyCode(code)}
                  onResend={() => void handleSendCode()}
                  onBack={back}
                />
              </section>

              <section className="t-page" data-page-id="3" inert={step !== 'mfa'}>
                {step === 'mfa' && mfa && (
                  <LoginMfaStep
                    mfaToken={mfa.token}
                    onLogin={(user) => onLogin(user, mfa.method, true)}
                    onBack={back}
                  />
                )}
              </section>
            </div>

            {onCancel && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onCancel}
                className="mt-4 titlebar-no-drag"
              >
                {t('Cancel')}
              </Button>
            )}
          </div>
        </div>

        <footer className="flex-shrink-0 border-t border-line-control/70 px-6 py-3">
          <MadeInBrazilFooter />
        </footer>
      </div>
    </div>
  )
}
