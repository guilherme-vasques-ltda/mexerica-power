// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy, useEffect, useRef, useState } from 'react'

import { api } from '../api'
import { t } from '../i18n'
import { onStepUp } from '../lib/stepUp'
import { PanelErrorBoundary } from '../mexerica/error-recovery/PanelErrorBoundary'

import type { StepUpKind } from '../lib/stepUp'

const LazyMfaCodeDialog = lazy(() =>
  import('./MfaCodeDialog').then((m) => ({ default: m.MfaCodeDialog })),
)
const LazySignInAgainDialog = lazy(() =>
  import('../mexerica/web-sign-in-again/SignInAgainDialog').then((m) => ({
    default: m.SignInAgainDialog,
  })),
)

type PendingStepUp = {
  id: number
  kind: StepUpKind
  resolve: (ok: boolean) => void
}

/**
 * Answers step-up requests from any API call (lib/stepUp.ts): asks for a code,
 * confirms it with the backend, and lets the call run again. Mounted once.
 */
export function StepUpPrompt() {
  const [pending, setPending] = useState<PendingStepUp | null>(null)
  const [everOpened, setEverOpened] = useState(false)
  const nextIdRef = useRef(0)
  const resolveRef = useRef<((ok: boolean) => void) | null>(null)

  useEffect(() => {
    onStepUp(
      (kind) =>
        new Promise<boolean>((done) => {
          nextIdRef.current += 1
          resolveRef.current = done
          setPending({ id: nextIdRef.current, kind, resolve: done })
        }),
    )

    return () => {
      onStepUp(null)
      const activeResolve = resolveRef.current

      resolveRef.current = null
      activeResolve?.(false)
    }
  }, [])

  if (pending !== null && !everOpened) setEverOpened(true)

  function finish(ok: boolean) {
    const activeResolve = pending?.resolve ?? resolveRef.current

    resolveRef.current = null
    setPending(null)
    activeResolve?.(ok)
  }

  if (!everOpened) return null

  return (
    <PanelErrorBoundary
      panel="step-up-prompt"
      variant="modal"
      className="z-step-up"
      resetKey={pending ? pending.id : false}
      onClose={() => finish(false)}
    >
      <Suspense fallback={null}>
        <LazyMfaCodeDialog
          open={pending?.kind === 'mfa'}
          // Any action can ask for a code, including one confirmed in a dialog that
          // stays open until the action settles (#5817): this goes above them all.
          layer="stepUp"
          title={t('Confirm it’s you')}
          description={t('Enter a code from your authenticator app to continue.')}
          submitLabel={t('Continue')}
          onSubmit={async (code) => {
            await api.atlasReauthMfa(code)
            finish(true)
          }}
          onPasskey={async () => {
            await api.atlasReauthWithPasskey()
            finish(true)
          }}
          onClose={() => finish(false)}
        />
        {pending?.kind === 'sign_in' && (
          <LazySignInAgainDialog
            key={pending.id}
            onDone={() => finish(true)}
            onClose={() => finish(false)}
          />
        )}
      </Suspense>
    </PanelErrorBoundary>
  )
}
