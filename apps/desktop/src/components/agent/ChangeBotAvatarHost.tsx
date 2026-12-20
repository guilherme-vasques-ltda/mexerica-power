// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy } from 'react'

import { closeChangeBotAvatar, useChangeBotAvatarRequest } from '../../lib/changeBotAvatar'
import { PanelErrorBoundary } from '../../mexerica/error-recovery/PanelErrorBoundary'

const LazyChangeBotAvatarDialog = lazy(() =>
  import('./ChangeBotAvatarDialog').then((m) => ({ default: m.ChangeBotAvatarDialog })),
)

/** Mounted once: the face picker `openChangeBotAvatar` asks for. */
export function ChangeBotAvatarHost() {
  const request = useChangeBotAvatarRequest()

  return (
    <PanelErrorBoundary
      panel="change-bot-avatar"
      variant="modal"
      resetKey={request ? `${request.teamId}:${request.botId}` : false}
      onClose={closeChangeBotAvatar}
    >
      {request ? (
        <Suspense fallback={null}>
          <LazyChangeBotAvatarDialog key={request.botId} request={request} />
        </Suspense>
      ) : null}
    </PanelErrorBoundary>
  )
}
