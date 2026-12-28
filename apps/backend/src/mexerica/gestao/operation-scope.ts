import { supportChatOn } from '../support-chat/switch'

import {
  gestaoMe,
  isPeopleCapability,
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
      if (people && PEOPLE_PACKAGE_CAPABILITIES.some((cap) => cap === operation.capability))
        return true
      if (tickets && isTicketCapability(operation.capability)) return true

      return !isPeopleCapability(operation.capability) && managementOperationAllowed(key, operator)
    },
    capabilities(current: GestaoCapability[]): GestaoCapability[] {
      if (operator)
        return [
          ...restrictedCapabilities(review, people),
          ...(tickets ? TICKET_CAPABILITIES : []),
          ...(pagesGranted ? ([PAGES_READ] as const) : []),
        ]

      return people ? current : current.filter((cap) => !isPeopleCapability(cap))
    },
  }
}
