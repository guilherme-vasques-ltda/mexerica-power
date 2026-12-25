// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import * as atlas from './atlas.ts'
import { createConnectorInstall } from './connector-install.ts'

export const CANVA_CALLBACK_HOST = 'canva-callback'

export const {
  hasPending,
  startInstall,
  cancelAllPending,
  cancelPending,
  isCallbackUrl,
  handleCallback,
} = createConnectorInstall({
  name: 'Canva',
  host: CANVA_CALLBACK_HOST,
  start: atlas.startCanvaOAuth,
  cancel: atlas.cancelCanvaOAuth,
})
