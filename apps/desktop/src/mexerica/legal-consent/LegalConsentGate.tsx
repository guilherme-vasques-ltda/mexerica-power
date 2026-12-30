// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Loader2, LogOut } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

import { api } from '../../api'
import { addAccountRequest, requestAddAccount, subscribeAddAccount } from '../../app/accounts'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { keepsChats } from '../kept-chats/keptChats'
import { keepConsent, keptConsent } from '../opening/kept'

import { COVER_ATTR, coverOpen, setCoverOpen } from './consentCover'
import { LegalConsentStep } from './LegalConsentStep'

import type { LegalConsentStatus } from '../../../shared/mexerica/legal-consent'
import type { ReactNode } from 'react'

const ASK_AGAIN_MS = 15_000

type GateOutcome =
  | { key: string; kind: 'allowed'; unanswered?: true }
  | { key: string; kind: 'needed'; status: LegalConsentStatus }
  | { key: string; kind: 'failed' }

/** Blocks signed-in access until the account accepts the current Terms of Service and Privacy Policy.
 * When the backend starts asking with the workspace open, the screen covers it: the workspace stays
 * mounted, with what the person was writing, and loads again once the account accepts. An account
 * that had accepted when the app last asked goes in at once, and the answer covers it if that changed.
 * With no answer it stays in only if this computer keeps Chats to read, and is asked again. */
export function LegalConsentGate({
  userId,
  onLogout,
  children,
}: {
  userId: string
  onLogout: () => void
  children: ReactNode
}) {
  const [attempt, setAttempt] = useState(0)
  const [known] = useState(keptConsent)
  const [outcome, setOutcome] = useState<GateOutcome | null>(() =>
    known ? { key: `${userId}:0`, kind: 'allowed' } : null,
  )
  const [enteredAs, setEnteredAs] = useState<string | null>(known ? userId : null)
  const requestKey = `${userId}:${String(attempt)}`
  const entered = enteredAs === userId
  const adding = useSyncExternalStore(subscribeAddAccount, addAccountRequest) !== null

  const refused = useRef(false)

  const allow = useCallback(
    (version: string) => {
      keepConsent(version)
      setOutcome({ key: requestKey, kind: 'allowed' })
      setEnteredAs(userId)
      // What was refused meanwhile reads again now, not on its next timer.
      if (entered && refused.current) void queryClient.invalidateQueries()
      refused.current = false
    },
    [entered, requestKey, userId],
  )

  const again = useCallback(() => setAttempt((n) => n + 1), [])
  // The account whose workspace opened with no answer; it stays open whichever team is looked at.
  const openedOffline = useRef<string | null>(null)
  const returnFocus = useRef<Element | null>(null)

  useEffect(
    () =>
      api.onMexericaLegalConsentChanged(() => {
        refused.current = true
        keepConsent(null)
        if (!coverOpen()) returnFocus.current = document.activeElement
        again()
      }),
    [again],
  )

  useEffect(() => {
    let active = true

    api
      .mexericaLegalConsentRead()
      .then((res) => {
        if (!active) return
        if (!res.supported || res.status.allAccepted) {
          allow(res.supported ? res.status.version : 'unsupported')
        } else {
          refused.current = true
          keepConsent(null)
          setOutcome({ key: requestKey, kind: 'needed', status: res.status })
        }
      })
      .catch(async () => {
        const readable = keptConsent() && (openedOffline.current === userId || (await keepsChats()))

        if (!active) return
        if (readable) {
          openedOffline.current = userId
          setOutcome({ key: requestKey, kind: 'allowed', unanswered: true })

          return
        }
        refused.current = true
        setOutcome({
          key: requestKey,
          kind: 'failed',
        })
      })

    return () => {
      active = false
    }
    // `allow` follows `entered`; the account is asked again only for a new key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey])

  // An open workspace keeps its last answer while the next one loads.
  const current = outcome?.key === requestKey || entered ? outcome : null
  const blocked = current?.kind !== 'allowed'
  // The sign-in screen of another account goes over this one.
  const covered = entered && blocked && !adding
  const failed = current?.kind === 'failed'

  useEffect(() => {
    if (!failed) return
    window.addEventListener('online', again)

    return () => window.removeEventListener('online', again)
  }, [failed, again])

  const unanswered = outcome?.kind === 'allowed' && outcome.unanswered

  useEffect(() => {
    if (!unanswered) return
    const timer = window.setTimeout(again, ASK_AGAIN_MS)

    window.addEventListener('online', again)

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('online', again)
    }
  }, [unanswered, again, attempt])

  useEffect(() => {
    if (!covered) return
    setCoverOpen(true)
    window.api.suspendAppShortcuts(true)
    // Accepted meanwhile on another device: coming back to this window is enough.
    window.addEventListener('focus', again)

    return () => {
      setCoverOpen(false)
      window.api.suspendAppShortcuts(addAccountRequest() !== null)
      window.removeEventListener('focus', again)
      if (returnFocus.current instanceof HTMLElement) returnFocus.current.focus()
    }
  }, [covered, again])

  const takeFocus = useCallback((el: HTMLDivElement | null) => el?.focus(), [])

  const screen = (
    <div
      ref={entered ? takeFocus : undefined}
      tabIndex={-1}
      {...{ [COVER_ATTR]: '' }}
      className={clsx(
        'fixed inset-0 flex flex-col overflow-y-auto px-6 pb-12 pt-14 text-main outline-none',
        // Over any dialog the open workspace was showing, and opaque so none of it shows through.
        entered ? 'z-modal bg-main' : 'z-screen sidebar-surface',
      )}
    >
      <div className="titlebar-drag absolute inset-x-0 top-0 h-11" aria-hidden="true" />
      <div className="m-auto w-full">
        {current?.kind === 'needed' && (
          <LegalConsentStep
            status={current.status}
            onAccepted={(next) => allow(next.version)}
            onLogout={onLogout}
          />
        )}
        {failed && (
          <div
            role="alert"
            className="mx-auto flex max-w-sm flex-col items-center gap-3 text-center"
          >
            <MexeriquinhaImage
              art="berga"
              state="erro"
              size={72}
              className="size-[72px] object-contain"
            />
            <div>
              <h1 className="text-[15px] font-semibold text-primary">
                {navigator.onLine ? t('Could not reach the server') : t('You are offline')}
              </h1>
              <p className="mt-1 text-[13px] text-secondary">
                {navigator.onLine
                  ? t('Check your internet connection and try again.')
                  : t('Mexerica opens by itself when the internet comes back.')}
              </p>
            </div>
            <Button type="button" size="sm" variant="secondary" onClick={again}>
              {t('Try again')}
            </Button>
          </div>
        )}
        {current === null && (
          <div className="flex justify-center">
            <Loader2 className="size-5 animate-spin text-tertiary" />
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => requestAddAccount({ switching: true })}
        className="titlebar-no-drag fixed bottom-3 start-3 z-10 flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] text-tertiary transition-colors hover:bg-state-hover hover:text-secondary"
      >
        <LogOut className="size-3.5" strokeWidth={1.8} />
        {t('Switch account')}
      </button>
    </div>
  )

  if (!entered) return screen

  return (
    <>
      <div className="contents" inert={covered}>
        {children}
      </div>
      {covered && createPortal(screen, document.body)}
    </>
  )
}
