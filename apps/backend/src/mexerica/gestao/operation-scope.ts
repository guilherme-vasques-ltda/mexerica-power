import { config } from '@/config'

import { supportChatOn } from '../support-chat/switch'

import {
  BILLING_ACT,
  BILLING_READ,
  gestaoMe,
  isBillingCapability,
  isPeopleCapability,
  isStockCapability,
  PAGES_READ,
  PEOPLE_PACKAGE_CAPABILITIES,
  restrictedCapabilities,
  TICKET_CAPABILITIES,
} from './contract'
import { managementOperationAllowed } from './moderation'
import { publicationReviewOperation } from './publication-review'

import type { GestaoCapability } from './contract'
import type { Operation } from './operations'

const isTicketCapability = (capability: GestaoCapability) =>
  TICKET_CAPABILITIES.some((ticket) => ticket === capability)

export const meOperation: Operation = {
  action: 'me.read',
  capability: 'self.read',
  run: ({ decision }) =>
    Promise.resolve({
      body: {
        ...gestaoMe(decision.operator),
        capabilities: supportChatOn()
          ? decision.capabilities
          : decision.capabilities.filter((capability) => !isTicketCapability(capability)),
      },
    }),
}

export function operationScope(
  operator: string | undefined,
  review: boolean,
  tickets: boolean,
  flags: { peopleEnabled?: () => boolean; pagesEnabled?: () => boolean },
) {
  const people = flags.peopleEnabled?.() === true
  const pagesGranted = Boolean(operator && people && flags.pagesEnabled?.() === true)

  return {
    includes(key: string, operation: Operation) {
      if (operation.capability === PAGES_READ) return pagesGranted
      if (publicationReviewOperation(key)) return review
      if (isBillingCapability(operation.capability)) {
        if (config.mexericaCloudSale.mode !== 'simulated') return false
        if (operator) return true
      }
      if (operator && isStockCapability(operation.capability)) return true
      if (people && PEOPLE_PACKAGE_CAPABILITIES.some((cap) => cap === operation.capability))
        return true
      if (tickets && isTicketCapability(operation.capability)) return true

      return !isPeopleCapability(operation.capability) && managementOperationAllowed(key, operator)
    },
    refusal(userId: string, role: 'owner' | 'viewer', capability: GestaoCapability) {
      if (!operator || (operator === userId && role === 'owner')) return null

      return isStockCapability(capability) || isBillingCapability(capability) ? 404 : 403
    },
    capabilities(
      current: GestaoCapability[],
      userId?: string,
      role?: 'owner' | 'viewer',
    ): GestaoCapability[] {
      if (operator)
        return [
          ...restrictedCapabilities(review, people),
          ...(config.mexericaCloudSale.mode === 'simulated' &&
          userId === operator &&
          role === 'owner'
            ? ([BILLING_READ, BILLING_ACT] as const)
            : []),
          ...(tickets ? TICKET_CAPABILITIES : []),
          ...(pagesGranted ? ([PAGES_READ] as const) : []),
        ].filter(
          (capability) =>
            (!isStockCapability(capability) || (userId === operator && role === 'owner')) &&
            (!isBillingCapability(capability) ||
              (config.mexericaCloudSale.mode === 'simulated' &&
                userId === operator &&
                role === 'owner')),
        )

      const granted = (people ? current : current.filter((cap) => !isPeopleCapability(cap))).filter(
        (capability) =>
          config.mexericaCloudSale.mode === 'simulated' || !isBillingCapability(capability),
      )

      return config.mexericaCloudSale.mode === 'simulated' && role === 'owner'
        ? [...granted, BILLING_READ, BILLING_ACT]
        : granted
    },
  }
}
