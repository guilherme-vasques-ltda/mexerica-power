import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { deviceCredentialStore } from '../../local-runtime/device-credential.ts'

import { encode, unavailable } from './bindings.ts'
import { requireProtectedBoxHost } from './box-confinement.ts'
import { reserveEngine } from './external.ts'
import { EngineHost } from './host.ts'
import { enginePackage, engineProvider, engineVersion } from './inventory.ts'
import { linuxEngineIssue } from './platform.ts'
import { createProfile, engineProfile, scopeOf, verifiedProgram } from './profile.ts'
import { engineTransport } from './transport.ts'
import { vpsMessage } from './vps-copy.ts'
import { sameConnection, vpsLease } from './vps-lease.ts'
import { readVpsVault } from './vps-vault.ts'

import type { Identity } from './profile.ts'
import type { Offer, ReadVault } from './vps-vault.ts'
import type { DeviceCredential } from '../../local-runtime/device-credential.ts'
import type { TunnelPurpose } from '../../local-runtime/tunnel-protocol.ts'

function resource(file: string) {
  const stat = lstatSync(file)

  if (!stat.isFile() || stat.nlink !== 1 || stat.mode & 0o333) throw unavailable()

  return readFileSync(file)
}

export function agentProgram(bundle: string) {
  const folder = path.join(bundle, engineProvider)
  const file = reserveEngine(folder)
  const { sha256, notices, noticesSha256 } = enginePackage
  const inventory = JSON.parse(
    resource(path.join(bundle, 'engine-inventory.json')).toString(),
  ) as Record<string, unknown>

  if (
    !lstatSync(folder).isDirectory() ||
    inventory.target !== process.platform + '-' + process.arch ||
    inventory.version !== engineVersion ||
    inventory.file !== enginePackage.file ||
    inventory.sha256 !== sha256 ||
    inventory.notices !== notices ||
    inventory.noticesSha256 !== noticesSha256 ||
    createHash('sha256')
      .update(resource(path.join(folder, notices)))
      .digest('hex') !== noticesSha256
  )
    throw unavailable()
  resource(file)
  verifiedProgram(file)

  return file
}

function profile(root: string, identity: Identity, offer: Offer, installationId?: string) {
  const scope = scopeOf(identity)
  // Replacing a shared item must never repoint an existing Bot to a different connection.
  const config = [
    offer.kind,
    offer.model,
    ...(offer.kind === 'card' ? [offer.protocol, offer.baseUrl] : []),
    ...(installationId ? [installationId] : []),
  ]
  const address = createHash('sha256').update(JSON.stringify(config)).digest('hex')
  const link = path.join(root, 'vps-' + scope + '-' + address)
  let id: string

  if (!lstatSync(link, { throwIfNoEntry: false })) {
    id = createProfile(root, scope)
    writeFileSync(link, id, { mode: 0o400, flag: 'wx' })
  } else id = resource(link).toString()
  const { account } = engineProfile(root, scope, id)

  return { id, account, link }
}

type Settings = {
  identity: Identity
  current: () => boolean
  file: string
  root: string
  read: ReadVault
  notify: () => void
  box?: { cli: string; socketDir: string; installationId: string }
}

export function requireBoxConfinement(candidate: object = EngineHost) {
  if (Reflect.get(candidate, 'boxConfinementVersion') !== 1) throw unavailable()
}

function installation({ identity, current, file, root, read, box }: Settings, offer: Offer) {
  if (box) requireBoxConfinement()
  verifiedProgram(file)
  const { id, account, link } = profile(root, identity, offer, box?.installationId)
  const binding = encode({
    kind: 'vault',
    model: offer.model,
    revision: offer.revision,
    managed: offer.kind === 'managed',
  })
  const refuse = () => Promise.reject(unavailable())
  const host = new EngineHost({
    file,
    root,
    identity: () => (current() ? identity : null),
    keys: {
      get: (key) => Promise.resolve(key === account ? binding : null),
      set: refuse,
      delete: refuse,
    },
    vault: vpsLease(identity, id, offer, read),
    ...(box ? { box: { cli: box.cli, socketDir: box.socketDir } } : {}),
  })
  const transport = engineTransport(host)

  return {
    id,
    offer,
    host,
    transport,
    link,
    close() {
      transport.close()
      host.close()
    },
  }
}

export function vpsEngine(settings: Settings) {
  let live: ReturnType<typeof installation> | undefined
  let probing: ReturnType<typeof installation> | undefined
  let warned: 'vault' | 'package' | undefined
  let pending = false
  let closed = false
  const { current, notify, box } = settings
  const stop = new AbortController()
  const read: ReadVault = async (access, signal) => {
    if (closed || !current()) throw unavailable()
    if (box) requireProtectedBoxHost()
    try {
      const result = await settings.read(access, signal)

      if (closed || !current() || signal?.aborted) throw unavailable()

      return result
    } finally {
      if (box) requireProtectedBoxHost()
    }
  }

  function reset() {
    live?.close()
    probing?.close()
    live = undefined
    probing = undefined
  }

  async function refresh() {
    if (pending || closed) return
    let problem: 'vault' | 'package' = 'vault'

    pending = true
    try {
      if (!current()) throw unavailable()
      const offer = await read(undefined, stop.signal)

      if (closed || !current()) throw unavailable()
      problem = 'package'
      verifiedProgram(settings.file)
      if (live && sameConnection(live.offer, offer)) {
        if (resource(live.link).toString() !== live.id) throw unavailable()
        engineProfile(settings.root, scopeOf(settings.identity), live.id)

        return
      }
      reset()
      const next = installation({ ...settings, read }, offer)

      probing = next
      try {
        await next.host.probe(next.id)
        if (closed || !current()) throw unavailable()
        live = next
        warned = undefined
      } finally {
        if (probing === next) {
          probing = undefined
          if (!live) next.close()
        }
      }
    } catch {
      reset()
      if (!closed && warned !== problem && current()) {
        warned = problem
        console.error(vpsMessage(problem))
      }
    } finally {
      pending = false
      if (!closed) notify()
    }
  }

  return {
    refresh,
    status() {
      if (!live || !current()) return {}
      const { id, offer } = live

      return {
        mexericaEngine: {
          version: 1,
          ...(box ? { box: true as const } : { vps: true as const }),
          build: engineVersion,
          profiles: [
            {
              instanceId: id,
              label: 'Mexerica Engine',
              kind: offer.kind,
              model: offer.model,
              ready: true,
            },
          ],
        },
      }
    },
    open(purpose: TunnelPurpose, id?: string) {
      return live && id === live.id && current() ? live.transport.open(purpose, id) : null
    },
    close() {
      closed = true
      stop.abort()
      reset()
    },
  }
}

export function startVps(
  device: DeviceCredential | null,
  root: string,
  bundle: string,
  cli: string | undefined,
  notify: () => void,
) {
  if (
    !device ||
    device.box ||
    !cli ||
    process.platform !== 'linux' ||
    process.argv[3] !== '--verified-linux-engine'
  )
    return
  const identity = { owner: device.userId, device: device.deviceId, server: device.apiUrl }
  const store = deviceCredentialStore(root)
  const current = () => {
    const saved = store.read(identity.server)

    return (
      !!saved &&
      saved.userId === identity.owner &&
      saved.deviceId === identity.device &&
      saved.credential === device.credential &&
      !saved.box
    )
  }

  try {
    if (linuxEngineIssue()) throw unavailable()
    const file = agentProgram(bundle)
    const engine = vpsEngine({
      file,
      root,
      identity,
      current,
      read: readVpsVault(cli, root, identity),
      notify,
    })
    const timer = setInterval(() => void engine.refresh(), 30000)

    timer.unref()
    void engine.refresh()

    return {
      ...engine,
      close() {
        clearInterval(timer)
        engine.close()
      },
    }
  } catch {
    console.error(vpsMessage('package'))

    return
  }
}
