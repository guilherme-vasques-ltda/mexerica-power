// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy } from 'react'

import { useChangeBotAvatarRequest } from '../../lib/changeBotAvatar'

const LazyChangeBotAvatarDialog = lazy(() =>
  import('./ChangeBotAvatarDialog').then((m) => ({ default: m.ChangeBotAvatarDialog })),
)

/** Mounted once: the face picker `openChangeBotAvatar` asks for. */
export function ChangeBotAvatarHost() {
  const request = useChangeBotAvatarRequest()

  return request ? (
    <Suspense fallback={null}>
      <LazyChangeBotAvatarDialog key={request.botId} request={request} />
    </Suspense>
  ) : null
}
