import { config } from '@/config'

import { hasGmailAccount } from '../../gmail-accounts'
import { mailActive, mailEnabled } from '../../mail/plugin'
import { whatsappCapabilities } from '../../whatsapp/capabilities'
import { services } from '../runtime'

import type { Sources } from './projection'

export const currentSources: Sources = {
  delegations: (scope) => services.available(scope),
  whatsapp: () => whatsappCapabilities(config.mexericaWhatsapp),
  gmail: ({ userId, teamId }) => hasGmailAccount(userId, teamId),
  mail: async (scope) => (mailEnabled() ? mailActive(scope) : null),
}
