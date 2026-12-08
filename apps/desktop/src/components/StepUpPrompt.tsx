// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy, useEffect, useState } from 'react'

import { api } from '../api'
import { t } from '../i18n'
import { onStepUp } from '../lib/stepUp'

const LazyMfaCodeDialog = lazy(() =>
  import('./MfaCodeDialog').then((m) => ({ default: m.MfaCodeDialog })),
)

/**
 * Answers step-up requests from any API call (lib/stepUp.ts): asks for a code,
 * confirms it with the backend, and lets the call run again. Mounted once.
 */
export function StepUpPrompt() {
  const [resolve, setResolve] = useState<((ok: boolean) => void) | null>(null)
  const [everOpened, setEverOpened] = useState(false)

  useEffect(() => {
    onStepUp(() => new Promise<boolean>((done) => setResolve(() => done)))

    return () => onStepUp(null)
  }, [])

  if (resolve !== null && !everOpened) setEverOpened(true)

  function finish(ok: boolean) {
    resolve?.(ok)
    setResolve(null)
  }

  if (!everOpened) return null

  return (
    <Suspense fallback={null}>
      <LazyMfaCodeDialog
        open={resolve !== null}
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
    </Suspense>
  )
}
