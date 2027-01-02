// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import * as atlas from './atlas.ts'
import { createConnectorInstall } from './connector-install.ts'

export const {
  hasPending,
  startInstall,
  cancelAllPending,
  cancelPending,
  isCallbackUrl,
  handleCallback,
} = createConnectorInstall({
  name: 'Vercel',
  host: 'vercel-callback',
  start: atlas.startVercelOAuth,
  cancel: atlas.cancelVercelOAuth,
})
