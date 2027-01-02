// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

export class CredentialStorageUnavailable extends Error {}

export type CredentialActions = {
  current: () => boolean
  test: (key: string, signal: AbortSignal) => Promise<boolean>
  save: (key: string, current: () => boolean) => Promise<boolean>
  remove?: (current: () => boolean) => Promise<boolean>
  /** Saves the key the person already keeps elsewhere in Mexerica. Main reads it; the page never does. */
  reuse?: (current: () => boolean, signal: AbortSignal) => Promise<boolean>
}

export function createCredentialFlow(actions: CredentialActions) {
  let tested: string | undefined
  let busy = false
  const abort = new AbortController()
  const current = () => {
    try {
      return !abort.signal.aborted && actions.current()
    } catch {
      return false
    }
  }

  return {
    current,
    close() {
      tested = undefined
      abort.abort()
    },
    async run(action: unknown, value?: unknown) {
      if (busy || !current()) return 'denied'
      if (action !== 'test' && action !== 'save' && action !== 'remove' && action !== 'reuse')
        return 'denied'
      if (action === 'remove' && (value !== undefined || !actions.remove)) return 'denied'
      if (action === 'reuse') {
        if (value !== undefined || !actions.reuse) return 'denied'
        tested = undefined
        busy = true
        try {
          return (await actions.reuse(current, abort.signal)) && current() ? 'saved' : 'failed'
        } catch {
          return 'failed'
        } finally {
          busy = false
        }
      }
      const key = typeof value === 'string' && value.length <= 2048 ? value.trim() : ''

      if (action !== 'remove' && !/^[\x21-\x7e]{1,2048}$/.test(key)) {
        tested = undefined

        return 'invalid'
      }
      const fingerprint = createHash('sha256').update(key).digest('hex')

      busy = true
      try {
        if (action === 'test') {
          tested = undefined
          if (!(await actions.test(key, abort.signal)) || !current()) return 'failed'
          tested = fingerprint

          return 'tested'
        }
        if (action === 'remove') {
          tested = undefined

          return (await actions.remove?.(current)) ? 'saved' : 'failed'
        }
        if (tested !== fingerprint) return 'untested'
        tested = undefined

        return (await actions.save(key, current)) ? 'saved' : 'failed'
      } catch (error) {
        return action === 'save' && error instanceof CredentialStorageUnavailable
          ? 'storageUnavailable'
          : 'failed'
      } finally {
        busy = false
      }
    },
  }
}
