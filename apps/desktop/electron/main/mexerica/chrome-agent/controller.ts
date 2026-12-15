import { handBack } from '../../local-runtime/browser-hand-back.ts'

import { ChromeBridge } from './bridge.ts'

let changed: (() => void) | undefined
let foregroundInput = false

export const chromeBridge = new ChromeBridge(
  () => changed?.(),
  (lease, tab) => {
    if (lease.team) handBack(lease.team, lease.session, { surface: 'chrome', tab })
  },
)

export function watchChromeBridge(listener: () => void): void {
  changed = listener
}

export const foregroundInputAllowed = () => foregroundInput

export function allowForegroundInput(allowed: boolean): void {
  foregroundInput = allowed
}

export function resetNativeControl(): void {
  chromeBridge.close()
  foregroundInput = false
}
