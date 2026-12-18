// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isLiveProvider } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { LiveProvider } from '../../../../../../packages/skyberga/src/v1.4.ts'

let offered: readonly LiveProvider[] | null = null

/**
 * What the server said about the Live providers it offers. A server that says nothing predates
 * the list, and every provider stays as it was; a list turns off every provider it leaves out.
 */
export function setLiveOffer(value: unknown) {
  offered = Array.isArray(value) ? value.filter((each) => isLiveProvider(each)) : null
}

export const liveOffered = (provider: LiveProvider) => offered?.includes(provider) ?? true
