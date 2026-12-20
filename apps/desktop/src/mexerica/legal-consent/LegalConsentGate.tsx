// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Loader2, LogOut } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { requestAddAccount } from '../../app/accounts'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { LegalConsentStep } from './LegalConsentStep'

import type { LegalConsentStatus } from './contract'
import type { ReactNode } from 'react'

type GateOutcome =
  | { key: string; kind: 'allowed' }
  | { key: string; kind: 'needed'; status: LegalConsentStatus }
  | { key: string; kind: 'failed'; message: string }

/** Blocks signed-in access until the account accepts the current Terms of Service and Privacy Policy. */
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
  const [outcome, setOutcome] = useState<GateOutcome | null>(null)
  const requestKey = `${userId}:${String(attempt)}`

  useEffect(() => {
    let active = true

    api
      .mexericaLegalConsentRead()
      .then((res) => {
        if (!active) return
        if (!res.supported || res.status.allAccepted) {
          setOutcome({ key: requestKey, kind: 'allowed' })
        } else {
          setOutcome({ key: requestKey, kind: 'needed', status: res.status })
        }
      })
      .catch((err: unknown) => {
        if (!active) return
        setOutcome({
          key: requestKey,
          kind: 'failed',
          message: err instanceof Error ? err.message : String(err),
        })
      })

    return () => {
      active = false
    }
  }, [requestKey])

  const current = outcome?.key === requestKey ? outcome : null

  if (current?.kind === 'allowed') return <>{children}</>

  return (
    <div className="fixed inset-0 z-screen flex flex-col overflow-y-auto sidebar-surface px-6 pb-12 pt-14 text-main">
      <div className="titlebar-drag absolute inset-x-0 top-0 h-11" aria-hidden="true" />
      <div className="m-auto w-full">
        {current?.kind === 'needed' && (
          <LegalConsentStep
            status={current.status}
            onAccepted={() => setOutcome({ key: requestKey, kind: 'allowed' })}
            onLogout={onLogout}
          />
        )}
        {current?.kind === 'failed' && (
          <div className="mx-auto flex max-w-sm flex-col items-center gap-3 text-center">
            <p className="text-[13px] text-secondary">{current.message}</p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setAttempt((n) => n + 1)}
            >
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
        className="titlebar-no-drag fixed bottom-3 left-3 z-10 flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] text-tertiary transition-colors hover:bg-state-hover hover:text-secondary"
      >
        <LogOut className="size-3.5" strokeWidth={1.8} />
        {t('Switch account')}
      </button>
    </div>
  )
}
