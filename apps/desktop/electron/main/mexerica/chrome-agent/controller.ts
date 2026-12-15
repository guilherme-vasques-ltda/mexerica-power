import { ChromeBridge } from './bridge.ts'

let changed: (() => void) | undefined
let foregroundInput = false

export const chromeBridge = new ChromeBridge(
  () => changed?.(),
  (lease, tab) => {
    const { team, session } = lease

    if (!team) return
    void import('../../local-runtime/browser-hand-back.ts')
      .then(({ handBack }) => handBack(team, session, { surface: 'chrome', tab }))
      .catch(() => {})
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
