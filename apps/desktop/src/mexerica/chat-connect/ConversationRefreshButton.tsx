import { RefreshCw } from 'lucide-react'
import { useContext, useRef, useState } from 'react'

import { ConversationRefreshContext } from '../../components/agent/panel/turnRetryContext'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

function RefreshButton({ refresh }: { refresh: () => Promise<void> }) {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)

  return (
    <Button
      size="xs"
      variant="secondary"
      disabled={busy}
      focusableWhenDisabled
      aria-busy={busy}
      onClick={() => {
        if (pending.current) return
        pending.current = true
        setBusy(true)
        void refresh().finally(() => {
          pending.current = false
          setBusy(false)
        })
      }}
    >
      <RefreshCw aria-hidden className="h-3.5 w-3.5" />
      {busy ? t('Updating…') : t('Refresh conversation')}
    </Button>
  )
}

export function ConversationRefreshButton(target: { partId: string } | { sessionId: string }) {
  const context = useContext(ConversationRefreshContext)

  if (
    !context ||
    ('partId' in target ? target.partId !== context.partId : target.sessionId !== context.sessionId)
  )
    return null

  return <RefreshButton key={context.scope} refresh={() => context.refresh(context.scope)} />
}
