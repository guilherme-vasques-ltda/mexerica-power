import { isPeopleCapability, PEOPLE_PACKAGE_CAPABILITIES, restrictedCapabilities } from './contract'
import { managementOperationAllowed } from './moderation'
import { publicationReviewOperation } from './publication-review'

import type { GestaoCapability } from './contract'
import type { Operation } from './operations'

export function operationScope(operator: string | undefined, review: boolean, people: boolean) {
  return {
    includes(key: string, operation: Operation) {
      if (publicationReviewOperation(key)) return review
      if (people && PEOPLE_PACKAGE_CAPABILITIES.some((cap) => cap === operation.capability))
        return true

      return !isPeopleCapability(operation.capability) && managementOperationAllowed(key, operator)
    },
    capabilities(current: GestaoCapability[]) {
      if (operator) return restrictedCapabilities(review, people)

      return people ? current : current.filter((cap) => !isPeopleCapability(cap))
    },
  }
}
