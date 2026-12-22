// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import './mexerica/development-env.ts'

import identity from '../../../backend/src/mexerica/identity.json' with { type: 'json' }
import { devProfileName } from '../../../../brand/local-paths.ts'

export const isDev = Boolean(process.env.VITE_DEV_SERVER_URL)
export const PRODUCT_NAME = 'Nuphos'
/** Opens the app from a browser tab: the scheme `main.ts` registers. */
export const APP_OPEN_LINK = `${identity.publicScheme}://open`
export const APP_NAME = isDev ? devProfileName(process.env.ATLAS_DEV_SUFFIX) : identity.profileName

export function packagedSmokeHome(): string | undefined {
  return process.env.NUPHOS_E2E === '1' ? process.env.MEXERICA_SMOKE_HOME : undefined
}
