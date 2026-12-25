import { Suspense, lazy } from 'react'

import { PanelErrorBoundary } from '../error-recovery/PanelErrorBoundary'

import { closeBotInterview, useBotInterviewRequest } from './open'

const LazyDialog = lazy(() =>
  import('./BotInterviewDialog').then((m) => ({ default: m.BotInterviewDialog })),
)

/** Mounted once: the interview `openBotInterview` asks for. */
export function BotInterviewHost() {
  const request = useBotInterviewRequest()

  return (
    <PanelErrorBoundary
      panel="bot-interview"
      variant="modal"
      resetKey={request ? `${request.teamId}:${request.sessionId}` : false}
      onClose={closeBotInterview}
    >
      {request ? (
        <Suspense fallback={null}>
          <LazyDialog key={request.sessionId} {...request} onClose={closeBotInterview} />
        </Suspense>
      ) : null}
    </PanelErrorBoundary>
  )
}
