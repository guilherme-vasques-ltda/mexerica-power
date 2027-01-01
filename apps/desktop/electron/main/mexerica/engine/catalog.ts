import { readBinding, unavailable } from './bindings.ts'
import { advertisedModels, connectionModels, hiddenModels } from './catalog-models.ts'
import {
  adoptLegacyProfile,
  availableLegacy,
  checked,
  connectProfile,
  connectionLabel,
  profileProtocol,
  renameProfile,
} from './catalog-profile.ts'
import { advertisedProfiles, recordPublicSearch } from './catalog-report.ts'
import { connectedImage } from './image-cards.ts'
import { engineVersion } from './inventory.ts'
import { engineProfile, scopeOf, verifiedProgram } from './profile.ts'
import { decisionModels } from './reply-decision.ts'

import type { EngineSetup, LocalEngine, Profile } from '../../../../src/mexerica/engine/contract'
import type { KeyStore } from '../compatible-connection.ts'
import type { ImageConnection, ImageConnections } from '../image-connections.ts'
import type { EngineCards } from './card.ts'
import type { ModelMenuRequest } from './catalog-models.ts'
import type { EngineHost } from './host.ts'
import type { Identity } from './profile.ts'
import type { QuickDecision } from './quick-decision.ts'

type Settings = {
  quickDecision?: QuickDecision
  connections?: ImageConnections
  legacy?: EngineCards
  modelList?: () => boolean
  cardOff?: (card: string) => boolean
  host: EngineHost
  file: string
  root: string
  keys: KeyStore
  identity: () => Identity | null
  notify: () => void
}
export function selectionCatalog(settings: Settings) {
  const { host, file, root, keys, identity, notify, connections, legacy, modelList, cardOff } =
    settings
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
      identity: current,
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
    const state: LocalEngine = {
      build: engineVersion,
      profiles: [],
      ...(legacy && {
        legacy: availableLegacy(legacy, account, profiles).map(({ instanceId, card }) => ({
          instanceId,
          card,
        })),
      }),
    }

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
        if (cardOff?.(profile.card)) throw unavailable()
        const { account: key, folder } = engineProfile(root, account.scope, profile.instanceId)
        const binding = await readBinding(keys, key)

        row.protocol = profileProtocol(profile, binding, legacy, account.identity.owner)
        await host.probe(profile.instanceId)
        const image = connectedImage(binding, host, keys, key, profile, account.check)
        const options = { owner: account.identity.owner, legacy, list: modelList?.() }

        if (image) images.push(image)
        row.ready = true
        row.models = advertisedModels(folder, binding, options)
        row.hiddenModels = hiddenModels(folder, binding)
        const decisions = decisionModels(binding, account.identity, {
          cards: legacy,
          quickDecision: settings.quickDecision,
        })

        if (decisions.length) row.decisionModels = decisions
        recordPublicSearch(state, profile.instanceId, binding)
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

      if (session?.owner !== ownerId || session.server !== api || !current()) return []

      return live?.images ?? []
    }
  }

  const legacyDeps = { host, file, legacy, keys, root }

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
    legacyForApproval: (id: string) =>
      run(async (account, rows) =>
        availableLegacy(legacy, account, rows).find((row) => row.instanceId === id),
      ),
    adoptLegacy: (id: string, ref: string) =>
      run((account, rows) =>
        adoptLegacyProfile(legacyDeps, account, rows, id, ref, (next) => save(account, next)),
      ),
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
        await save(account, await renameProfile(legacyDeps, account, rows, id, label))
      }),
    models: (request: ModelMenuRequest) =>
      run(async (account, rows) => {
        if (!rows.some((row) => row.instanceId === request.id && row.primary)) throw unavailable()
        const result = await connectionModels({ ...legacyDeps, ...account, ...request })

        if (request.action !== 'read') await publish(account, rows)

        return result
      }),
    connect: (setup: EngineSetup, model: string, sourceInstanceId?: string) =>
      run((account, rows) =>
        connectProfile(
          host,
          rows,
          setup,
          model,
          sourceInstanceId,
          account.check,
          (next) => publish(account, next),
          (next) => save(account, next),
        ),
      ),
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
