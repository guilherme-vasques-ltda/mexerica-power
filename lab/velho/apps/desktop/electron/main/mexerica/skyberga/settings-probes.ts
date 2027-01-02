// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isJevSource, keyPromptSource } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { jevKeyAccount } from './decision-http.ts'
import { geminiBase, testTypeSafeConnection } from './decision-providers.ts'
import { isConnectionTest, reuseFor, selectedOpenRouterModel } from './settings-wire.ts'
import type { WebContents } from 'electron'
import type { SettingsOptions } from './settings-native.ts'
import type { ConnectionTest } from './settings-wire.ts'
import type { SessionOwner } from './session-controller.ts'

export function settingsProbes(options: SettingsOptions) {
  let epoch = 0
  let writing = false
  let prompting = false
  const pending = new Set<AbortController>()
  const offline = (): ConnectionTest => ({ ok: false, reason: 'offline' })
  const denied = { ok: false, reason: 'consent_required' } as const

  function invalidate() {
    epoch++
    for (const probe of pending) probe.abort()
  }

  return {
    epoch: () => epoch,
    invalidate,
    prompting: () => prompting,
    async prompt(user: SessionOwner, sender: WebContents, args: unknown, current: () => boolean) {
      const source = keyPromptSource(args)

      if (!source) return null
      if (prompting) return false
      prompting = true
      try {
        const values = await options.load(user)
        const openrouterModel = selectedOpenRouterModel(values)

        if (!current()) return false
        if (options.manageDecisionKey) {
          invalidate()

          return await options.manageDecisionKey(
            sender,
            { source, openrouterModel },
            async () => {
              invalidate()
              await options.update(user, { consent: false })
            },
            current,
          )
        }

        return await options.openCredential(sender, {
          slot: source,
          current,
          async test(key, signal) {
            const result = await testTypeSafeConnection(key, fetch, source, {
              geminiBase: geminiBase(),
              openrouterModel,
              signal,
            })

            return result.ok
          },
          async save(key, valid) {
            if (!valid()) return false
            writing = true
            invalidate()
            try {
              await options.keychain.set(jevKeyAccount(source), key)

              return true
            } finally {
              writing = false
            }
          },
        })
      } finally {
        prompting = false
      }
    },
    async test(
      user: SessionOwner,
      source: unknown,
      trusted: () => boolean,
    ): Promise<ConnectionTest> {
      if (!isJevSource(source)) return offline()
      const since = epoch
      const probe = new AbortController()

      pending.add(probe)
      const current = () =>
        !writing &&
        !(options.manageDecisionKey && prompting) &&
        !probe.signal.aborted &&
        since === epoch &&
        trusted()
      const permits = (values: Awaited<ReturnType<SettingsOptions['load']>>) =>
        values.decision.source === source && values.decision.consent && current()

      try {
        const values = await options.load(user)

        if (!permits(values)) return denied
        const model = selectedOpenRouterModel(values)
        const approved = async () => {
          const latest = await options.load(user)

          return (
            permits(latest) &&
            (source !== 'openrouter' || selectedOpenRouterModel(latest) === model)
          )
        }
        let result: unknown

        if (source === 'cloud') result = await options.cloudTest(user)
        else {
          const reuse = options.manageDecisionKey ? undefined : reuseFor(values.decision, values)

          // A persisted opt-in still selects Mexerica if the host cannot open that store.
          if (reuse && !options.credentials) return { ok: false, reason: 'missing_key' }
          const key =
            options.credentials && !options.manageDecisionKey
              ? await options.credentials.read(source, reuse, approved)
              : await options.keychain.get(jevKeyAccount(source))

          if (!(await approved()) || !current()) return denied
          if (!key) return { ok: false, reason: 'missing_key' }
          if (source === 'byok') result = await options.byokTest(key, probe.signal)
          else if (source === 'openrouter')
            result = await options.openrouterTest?.(key, model, probe.signal)
          else result = await options.directTest?.(source, key, probe.signal)
        }
        if (!(await approved()) || !current()) return denied

        if (!isConnectionTest(result, source)) return offline()
        if (result.ok && source === 'openrouter' && result.model !== model) return offline()

        return result
      } catch {
        return current() ? offline() : denied
      } finally {
        pending.delete(probe)
      }
    },
  }
}
