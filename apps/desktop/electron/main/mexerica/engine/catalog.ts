import { containsProviderKey } from '../compatible-provider-response.ts'

import { readBinding, unavailable } from './bindings.ts'
import { advertisedProfiles, checked, connectionLabel } from './catalog-profile.ts'
import { imageCard } from './image-cards.ts'
import { engineVersion } from './inventory.ts'
import { engineProfile, scopeOf, verifiedProgram } from './profile.ts'

import type { EngineHost } from './host.ts'
import type { Identity } from './profile.ts'
import type { EngineSetup, LocalEngine, Profile } from '../../../../src/mexerica/engine/contract'
import type { KeyStore } from '../compatible-connection.ts'
import type { ImageConnection, ImageConnections } from '../image-connections.ts'

type Settings = {
  connections?: ImageConnections
  host: EngineHost
  file: string
  root: string
  keys: KeyStore
  identity: () => Identity | null
  notify: () => void
}
export function selectionCatalog({
  host,
  file,
  root,
  keys,
  identity,
  notify,
  connections,
}: Settings) {
  let live: { scope: string; data: LocalEngine; images: ImageConnection[] } | undefined
  let serial = Promise.resolve()
  let epoch = 0

  function owner() {
    const current = identity()

    if (!current) throw unavailable()
    const scope = scopeOf(current)
    const check = () => {
      if (scopeOf(identity()) !== scope) throw unavailable()
    }

    return {
      scope,
      check,
      store: `mexerica-engine.catalog.${scope}`,
      id: (instance: string) =>
        `local_${current.owner}_${current.device}_mexerica-engine_${instance}`,
    }
  }
  type Owner = ReturnType<typeof owner>
  async function read(account: Owner) {
    const value = await keys.get(account.store)

    account.check()
    const rows: unknown = value ? JSON.parse(value) : []

    if (!Array.isArray(rows) || rows.length > 100) throw unavailable()

    return (rows as Profile[]).map(checked)
  }
  async function publish(account: Owner, profiles: Profile[]) {
    const images: ImageConnection[] = []
    const state: LocalEngine = { build: engineVersion, profiles: [] }

    for (const profile of profiles) {
      account.check()
      const runtimeId = account.id(profile.instanceId)
      const row: LocalEngine['profiles'][number] = {
        ...profile,
        label: connectionLabel(profile),
        runtimeId,
        ready: false,
      }

      try {
        const { account: key } = engineProfile(root, account.scope, profile.instanceId)
        const binding = await readBinding(keys, key)

        if (
          binding.model !== profile.model ||
          (binding.kind === 'managed') !== (profile.kind === 'managed') ||
          (binding.kind === 'card' && binding.sourceInstanceId !== profile.sourceInstanceId)
        )
          throw unavailable()
        if (profile.primary && profile.card === 'other' && !binding.kind)
          row.protocol = binding.protocol
        await host.probe(profile.instanceId)
        if (profile.primary && !binding.kind) {
          const { revision, protocol, baseUrl, model, models } = binding

          images.push(
            imageCard(host, keys, key, profile, account.check, {
              revision,
              type: protocol,
              baseUrl,
              models: models ?? [model],
            }),
          )
        }
        row.ready = true
      } catch {
        /* Keep the identity visible for recovery. Never repair it by opening a CLI. */
      }
      state.profiles.push(row)
    }
    account.check()
    live = { scope: account.scope, data: state, images }
    connections?.changed?.()
    notify()

    return state
  }
  function run<T>(task: (account: Owner, rows: Profile[]) => Promise<T>) {
    const account = owner()
    const current = epoch
    const check = account.check

    account.check = () => {
      check()
      if (current !== epoch) throw unavailable()
    }
    const result = serial.then(async () => {
      account.check()

      return task(account, await read(account))
    })

    serial = result.then(
      () => {},
      () => {},
    )

    return result
  }
  async function save(account: Owner, rows: Profile[]) {
    account.check()
    await keys.set(account.store, JSON.stringify(rows.map(checked)))

    return publish(account, rows)
  }
  const current = () => {
    try {
      if (owner().scope !== live?.scope) return
      verifiedProgram(file)

      return live.data
    } catch {
      return
    }
  }

  if (connections) {
    connections.list = (ownerId, api) => {
      const session = identity()

      if (!session || session.owner !== ownerId || session.server !== api || !current()) return []

      return live?.images ?? []
    }
  }

  return {
    current,
    status: () => advertisedProfiles(current()),
    reset() {
      epoch++
      live = undefined
      connections?.changed?.()
    },
    refresh: () =>
      run(async (account, rows) => {
        verifiedProgram(file)

        return publish(account, rows)
      }),
    remove: (id: string) =>
      run(async (account, rows) => {
        if (!rows.some((row) => row.instanceId === id)) throw unavailable()
        await host.signOut(id)
        account.check()
        await host.remove(id).catch(() => {})

        return save(
          account,
          rows.filter((row) => row.instanceId !== id),
        )
      }),
    rename: (id: string, label: string) =>
      run(async (account, rows) => {
        const item = rows.find((row) => row.instanceId === id && row.primary && row.kind === 'card')

        if (!item || typeof label !== 'string') throw unavailable()
        const next = checked({ ...item, customLabel: label.trim() })
        const key = engineProfile(root, account.scope, id).account
        const binding = await readBinding(keys, key)

        if (binding.kind || containsProviderKey(next.customLabel ?? '', binding.key))
          throw unavailable()

        await save(
          account,
          rows.map((row) => (row === item ? next : row)),
        )
      }),
    connect: (setup: EngineSetup, model: string, sourceInstanceId?: string) =>
      run(async (account, rows) => {
        const { card, value, label, instanceId: replace } = setup
        const sameCard = rows.filter((row) => row.card === card)
        const previous = sourceInstanceId
          ? sameCard.find((row) => row.sourceInstanceId === sourceInstanceId && row.model === model)
          : card === 'mexerica'
            ? sameCard.find((row) => row.primary)
            : sameCard.find((row) => row.instanceId === replace && row.primary)
        const rotate = replace !== undefined

        if (previous?.primary && sourceInstanceId) throw unavailable()
        if (
          rotate &&
          (!previous || sourceInstanceId || card === 'mexerica' || model !== previous.model)
        )
          throw unavailable()
        if (!previous && rows.length >= 100) throw unavailable()
        const instanceId = previous?.instanceId ?? host.create().instanceId
        const number =
          !sourceInstanceId && card !== 'mexerica'
            ? Math.max(0, ...sameCard.filter((row) => row.primary).map((row) => row.number ?? 1)) +
              1
            : undefined
        const profile =
          rotate && previous
            ? previous
            : checked({
                card,
                label,
                model,
                instanceId,
                kind: card === 'mexerica' ? 'managed' : 'card',
                sourceInstanceId: sourceInstanceId ?? previous?.sourceInstanceId,
                primary: previous?.primary ?? (sourceInstanceId ? undefined : true),
                number,
              })

        try {
          if (card === 'mexerica') await host.connectManaged(instanceId, model)
          else if (sourceInstanceId) await host.connectCard(instanceId, sourceInstanceId, model)
          else {
            if (
              !value?.apiKey ||
              !value.models.includes(model) ||
              (value.type !== 'openai-chat' && value.type !== 'anthropic-messages') ||
              (profile.customLabel && containsProviderKey(profile.customLabel, value.apiKey))
            )
              throw unavailable()
            await host.connect(
              instanceId,
              {
                model,
                protocol: value.type,
                baseUrl: value.baseUrl,
                models: [...new Set(value.models)],
              },
              value.apiKey,
            )
          }
          account.check()
          await host.probe(instanceId)
          const state = rotate
            ? await publish(account, rows)
            : await save(account, [...rows.filter((p) => p !== previous), profile])
          const item = state.profiles.find((row) => row.instanceId === instanceId && row.ready)

          if (!item) throw unavailable()

          return item
        } catch (error) {
          if (!previous) await host.remove(instanceId).catch(() => {})
          throw error
        }
      }),
    async share(
      id: string,
      install: (profile: Profile, settings: EngineSetup['value']) => Promise<string>,
      confirm: (instanceId: string) => Promise<void>,
    ) {
      return run(async (account, rows) => {
        const item = rows.find((p) => p.instanceId === id)

        if (!item || item.sourceInstanceId) throw unavailable()
        const runtime = await host.runtime(id)
        const binding = await readBinding(keys, engineProfile(root, account.scope, id).account)

        account.check()
        runtime.check()
        if (
          binding.revision !== runtime.revision ||
          binding.kind === 'card' ||
          binding.kind === 'vault'
        )
          throw unavailable()
        const external = await install(
          item,
          binding.kind === 'managed'
            ? undefined
            : {
                name: item.label,
                type: binding.protocol,
                baseUrl: binding.baseUrl,
                models: binding.models ?? [item.model],
                apiKey: binding.key,
              },
        )

        account.check()
        runtime.check()
        // Advertise the pair for confirmation, but keep the saved profile unchanged until then.
        const previous = live

        item.sourceInstanceId = external
        try {
          await publish(account, rows)
          await confirm(external)
          account.check()
          runtime.check()
          await keys.set(account.store, JSON.stringify(rows.map(checked)))
        } catch (error) {
          account.check()
          live = previous
          connections?.changed?.()
          notify()
          throw error
        }

        return external
      })
    },
  }
}
