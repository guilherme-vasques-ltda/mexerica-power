// What one connection by key needs to continue on Pi. The key is read for this computer's main
// process alone: the server and the windows only ever get the id of Pi's connection.
import { readBinding, unavailable } from './bindings.ts'
import { advertisedModels } from './catalog-models.ts'
import { bindingChatVeto } from './chat-model.ts'
import { connectionLabel } from './catalog-profile.ts'
import { initialModels, readModelVisibility } from './model-visibility.ts'
import { engineProfile } from './profile.ts'

import type { PiConnection } from '../../../../../runtime/image/mexerica/pi-connections.mjs'
import type { KeyStore } from '../compatible-connection.ts'
import type { EngineCards } from './card.ts'
import type { Identity } from './profile.ts'

type Profile = Parameters<typeof connectionLabel>[0]
export type OwnKey = { protocol: PiConnection['protocol']; baseUrl: string; key: string }
export type CopyableConnection = OwnKey & {
  label: string
  /** The one it starts on, then the others its owner did not hide. */
  models: string[]
  /** Also the hidden ones, which an Agent already on one still uses. */
  available: string[]
}
type Binding = Awaited<ReturnType<typeof readBinding>>
type Report = {
  owner: string
  legacy?: EngineCards
  list?: boolean
  piConnection?: (owner: string, key: OwnKey) => string | undefined
}

async function ownKey(
  binding: Binding,
  legacy: EngineCards | undefined,
  owner: string,
): Promise<OwnKey | undefined> {
  if (!binding.kind) {
    const { protocol, baseUrl, key } = binding

    return { protocol, baseUrl, key }
  }
  if (binding.kind !== 'card') return
  const saved = legacy?.resolve(owner, binding)
  const key = await saved?.key()

  return saved && key ? { protocol: saved.protocol, baseUrl: saved.baseUrl, key } : undefined
}

/** Compared again on every report, so a key changed on either side ends the pair. */
async function pairedConnection(binding: Binding, { legacy, owner, piConnection }: Report) {
  try {
    const own = piConnection && (await ownKey(binding, legacy, owner))

    return own && piConnection(owner, own)
  } catch {
    return undefined
  }
}

/** What a move to Pi and back has to know of a connection that is ready. */
export async function piReport(folder: string, binding: Binding, report: Report) {
  const { list, legacy, owner } = report
  const pair = await pairedConnection(binding, report)
  const row: { piConnection?: string; hiddenModels?: string[] } = pair ? { piConnection: pair } : {}

  if (!list || binding.kind === 'vault') return row
  const { available, seen, kinds } = readModelVisibility(folder, initialModels(binding))
  const veto = bindingChatVeto(binding, { cards: legacy }, owner)
  const off = new Set(seen.filter(({ visible }) => !visible).map(({ id }) => id))
  const hidden = available.filter((id) => off.has(id) && !kinds?.[id] && !veto(id))

  return hidden.length ? { ...row, hiddenModels: hidden } : row
}

export async function copyableConnection(
  { keys, root, legacy }: { keys: KeyStore; root: string; legacy?: EngineCards },
  account: { scope: string; identity: Identity; check: () => void },
  profile: Profile | undefined,
  list: boolean | undefined,
): Promise<CopyableConnection> {
  if (profile?.kind !== 'card') throw unavailable()
  const { folder, account: key } = engineProfile(root, account.scope, profile.instanceId)
  const binding = await readBinding(keys, key)
  const { owner } = account.identity
  const own = await ownKey(binding, legacy, owner)

  account.check()
  if (!own) throw unavailable()
  const shown = advertisedModels(folder, binding, { owner, legacy, list }) ?? [binding.model]

  return {
    ...own,
    label: connectionLabel(profile),
    models: [...new Set([...shown.filter((id) => id === binding.model), ...shown])],
    available: list ? readModelVisibility(folder, initialModels(binding)).available : shown,
  }
}
