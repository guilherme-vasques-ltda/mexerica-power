// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { shell } from 'electron'

import * as atlas from './atlas.ts'
import { connectorCallbackError, connectorCallbackParams } from './connector-oauth-callback.ts'
import { appCallbackUrl } from './mexerica/app-callback.ts'

const INSTALL_TIMEOUT_MS = 10 * 60 * 1000

type Pending = {
  teamId: string
  resolve: (result: ConnectorBindResult) => void
  reject: (err: Error) => void
  timeout: NodeJS.Timeout
}

type ConnectorBindResult = {
  bindingId: string
  teamId: string
  accountName: string
}

type ConnectorOAuth = {
  name: string
  /** The connector's own deep-link host. */
  host: string
  start: (teamId: string, share?: atlas.BindingShare) => Promise<atlas.OAuthStart>
  cancel: (teamId: string, state: string) => Promise<void>
}

/** The browser sign-in of a connector whose callback names one bound account. */
export function createConnectorInstall({ name, host, start, cancel }: ConnectorOAuth) {
  const tag = `[${name.toLowerCase()}-install]`
  const pending = new Map<string, Pending>()

  /** Whether a callback's state still belongs to an attempt in progress. */
  const hasPending = (state: string) => pending.has(state)

  async function startInstall(
    teamId: string,
    share?: atlas.BindingShare,
  ): Promise<ConnectorBindResult> {
    const { authorizeUrl, state } = await start(teamId, share)

    return new Promise<ConnectorBindResult>((resolve, reject) => {
      const timeout = setTimeout(() => {
        if (pending.delete(state)) {
          cancel(teamId, state).catch(() => {})
          reject(new Error(`${name} OAuth timed out — please try again.`))
        }
      }, INSTALL_TIMEOUT_MS)

      pending.set(state, { teamId, resolve, reject, timeout })
      shell.openExternal(authorizeUrl).catch(() => {
        if (pending.delete(state)) {
          clearTimeout(timeout)
          cancel(teamId, state).catch(() => {})
          reject(new Error(`Could not open ${name} authorization in your browser.`))
        }
      })
    })
  }

  function cancelAllPending() {
    for (const [state, p] of pending) {
      clearTimeout(p.timeout)
      cancel(p.teamId, state).catch(() => {})
      p.reject(new Error(`${name} OAuth cancelled`))
    }
    pending.clear()
  }

  // Cancel the server pending grant so a later browser approval cannot create a ghost binding.
  function cancelPending(teamId: string) {
    for (const [state, p] of pending) {
      if (p.teamId !== teamId) continue
      pending.delete(state)
      clearTimeout(p.timeout)
      cancel(teamId, state).catch(() => {})
      p.reject(new Error(`${name} OAuth cancelled`))
    }
  }

  function isCallbackUrl(rawUrl: string): boolean {
    return appCallbackUrl(rawUrl, host) !== null
  }

  async function handleCallback(rawUrl: string): Promise<void> {
    const parsed = appCallbackUrl(rawUrl, host)

    if (!parsed) return

    const state = parsed.searchParams.get('state')

    if (!state) {
      console.warn(`${tag} callback missing state — ignoring`)

      return
    }
    const p = pending.get(state)

    if (!p) {
      console.warn(`${tag} callback state did not match any pending OAuth — ignoring`)

      return
    }
    pending.delete(state)
    clearTimeout(p.timeout)
    const params = await connectorCallbackParams(parsed, p.teamId, atlas.completeConnectorOAuth)

    const error = params.get('error')

    if (error) {
      p.reject(connectorCallbackError(name, params))

      return
    }

    const bindingId = params.get('binding_id')
    const teamId = params.get('team_id') ?? p.teamId
    const accountName = params.get('account_name') ?? ''

    if (!bindingId) {
      p.reject(new Error(`${name} callback missing binding_id`))

      return
    }
    p.resolve({ bindingId, teamId, accountName })
  }

  return {
    hasPending,
    startInstall,
    cancelAllPending,
    cancelPending,
    isCallbackUrl,
    handleCallback,
  }
}
