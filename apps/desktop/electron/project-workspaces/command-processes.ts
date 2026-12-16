// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { stillCurrent } from '../account-request.ts'
import { vaultMasksFile } from '../mexerica/vault-masks.ts'

import { projectCommandsChanged } from './command-events.ts'
import { commandOutputMask } from './output-mask.ts'
import { ProcessManager } from './process-manager.ts'

import type { SignedIn } from '../account-request.ts'

let quitting = false

export const commandsQuitting = () => quitting

export const processes = new ProcessManager(
  () => commandOutputMask(vaultMasksFile()),
  undefined,
  undefined,
  undefined,
  projectCommandsChanged,
)
const observed = new WeakMap<AbortSignal, Set<string>>()

const activated = new Map<string, Set<string>>()

export function activateOnce(scope: string, workspace: string) {
  const seen = activated.get(scope) ?? new Set<string>()

  activated.set(scope, seen)
  if (seen.has(workspace)) return false
  seen.add(workspace)

  return true
}

export function observeAccount(account: SignedIn, scope: string) {
  stillCurrent(account)
  let scopes = observed.get(account.signal)

  if (!scopes) {
    scopes = new Set()
    observed.set(account.signal, scopes)
    account.signal.addEventListener(
      'abort',
      () => {
        for (const key of scopes!) activated.delete(key)
        void processes.stopMatching((run) => scopes!.has(run.scope), true).catch(() => {})
      },
      { once: true },
    )
  }
  scopes.add(scope)
}

export async function stopProjectCommands() {
  quitting = true
  await processes.stopMatching(() => true, true)
}
