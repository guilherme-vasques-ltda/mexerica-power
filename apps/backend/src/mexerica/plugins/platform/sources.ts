import { config } from '@/config'

import { gmailGenericEnabled } from '../../gmail-generic'
import { whatsappCapabilities } from '../../whatsapp/capabilities'
import { services } from '../runtime'

import type { Sources } from './projection'

export const currentSources: Sources = {
  delegations: (scope) => services.available(scope),
  whatsapp: () => whatsappCapabilities(config.mexericaWhatsapp),
  gmail: gmailGenericEnabled,
}
