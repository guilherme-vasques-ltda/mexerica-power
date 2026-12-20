// Each storage service's mark (MEP-1270). Where and under which license each file came from is in
// ORIGEM.md beside this file.
import cloudflare from '../../connect-ai/logos/lobe/cloudflare-color.svg?url'

import aws from './aws-color.svg?url'
import backblaze from './backblaze.svg?url'
import bunny from './bunny.svg?url'
import mamute from './mamute.png?url'

import type { ServiceId } from '../connect'

export const SERVICE_LOGOS: Record<ServiceId, string> = {
  r2: cloudflare,
  aws,
  b2: backblaze,
  bunny,
  mamute,
}
