import { timingSafeEqual } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
} from 'node:fs'
import { userInfo } from 'node:os'
import path from 'node:path'

import { dialBackend } from '../../../backend-socket.ts'
import { EXIT_REVOKED } from '../../local-runtime/device-credential.ts'

import { unavailable } from './bindings.ts'
import { protectBoxHost, requireProtectedBoxHost } from './box-confinement.ts'
import { boxHost } from './box-host.ts'
import { startBoxLiveProof } from './box-live-proof.ts'
import { linuxEngineIssue } from './platform.ts'
import { readVpsVault } from './vps-vault.ts'
import { agentProgram, requireBoxConfinement, vpsEngine } from './vps.ts'

const HOME = '/var/lib/mexerica-engine'
const SOCKET_DIR = '/run/mexerica-host'
const ACCOUNT = 'mexerica-engine'
const CREDENTIAL = 'device-credential.json'
const CREDENTIAL_MAX = 16_384

type BoxDevice = {
  box: true
  engineHost: true
  userId: string
  deviceId: string
  apiUrl: string
  credential: string
  installationId: string
}

function credentials(value: unknown) {
  return value && typeof value === 'object' ? (value as Partial<BoxDevice>) : null
}

export function isBoxHostCredential(value: unknown) {
  const saved = credentials(value)

  return (
    saved !== null &&
    (Object.hasOwn(saved, 'engineHost') ||
      (typeof saved.credential === 'string' && saved.credential.startsWith('mxe_')))
  )
}

const isId = (value: unknown) => typeof value === 'string' && /^[\w-]{1,128}$/u.test(value)

export function boxDevice(value: unknown, api: string): BoxDevice {
  const saved = credentials(value)
  const url = new URL(api)

  if (
    saved?.box !== true ||
    saved.engineHost !== true ||
    !isId(saved.userId) ||
    !isId(saved.deviceId) ||
    !isId(saved.installationId) ||
    typeof saved.credential !== 'string' ||
    !/^mxe_[\w-]{43}$/u.test(saved.credential) ||
    saved.apiUrl !== api ||
    url.protocol !== 'https:' ||
    url.origin !== api
  )
    throw unavailable()

  return saved as BoxDevice
}

export function isBoxHostLaunch(root: string) {
  if (process.env.HOME === HOME || process.env.XDG_RUNTIME_DIR === SOCKET_DIR) return true
  if (process.platform !== 'linux') return false
  try {
    if (userInfo().username === ACCOUNT) return true
  } catch {
    return true
  }
  try {
    return isBoxHostCredential(readSaved(root))
  } catch {
    return false
  }
}

function ownedPath(target: string, uid: number, directory: boolean) {
  const stat = lstatSync(target)

  if (
    (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1) ||
    stat.uid !== uid ||
    (stat.mode & 0o022) !== 0 ||
    realpathSync(target) !== target
  )
    throw unavailable()

  return stat.mode & 0o777
}

function protectedPath(target: string, uid: number, directory: boolean) {
  ownedPath(target, uid, directory)
  for (let folder = path.dirname(target); folder !== '/'; folder = path.dirname(folder)) {
    const owner = lstatSync(folder).uid

    if (owner !== 0 && owner !== uid) throw unavailable()
    ownedPath(folder, owner, true)
  }
}

function readSaved(root: string, uid?: number): unknown {
  const file = openSync(
    path.join(root, CREDENTIAL),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  )

  try {
    const stat = fstatSync(file)

    if (
      !stat.isFile() ||
      stat.size > CREDENTIAL_MAX ||
      (uid !== undefined && (stat.nlink !== 1 || stat.uid !== uid || (stat.mode & 0o777) !== 0o600))
    )
      throw unavailable()
    const data = Buffer.alloc(CREDENTIAL_MAX + 1)
    let size = 0

    while (size < data.length) {
      const count = readSync(file, data, size, data.length - size, null)

      if (!count) break
      size += count
    }
    if (size > CREDENTIAL_MAX) throw unavailable()

    return JSON.parse(data.toString('utf8', 0, size))
  } finally {
    closeSync(file)
  }
}

function sameDevice(current: BoxDevice, expected: BoxDevice) {
  return (
    current.userId === expected.userId &&
    current.deviceId === expected.deviceId &&
    current.installationId === expected.installationId &&
    current.apiUrl === expected.apiUrl &&
    timingSafeEqual(Buffer.from(current.credential), Buffer.from(expected.credential))
  )
}

export async function runBoxHost(
  root: string,
  bundle: string,
  cli: string | undefined,
  api: string,
) {
  const uid = process.getuid?.()

  if (
    process.platform !== 'linux' ||
    !uid ||
    userInfo().username !== ACCOUNT ||
    process.argv[3] !== '--verified-linux-engine' ||
    !cli ||
    !path.isAbsolute(cli) ||
    process.env.HOME !== HOME ||
    process.env.XDG_RUNTIME_DIR !== SOCKET_DIR ||
    process.env.DBUS_SESSION_BUS_ADDRESS !== `unix:path=${SOCKET_DIR}/bus` ||
    process.env.XDG_CONFIG_HOME !== undefined ||
    process.env.XDG_DATA_HOME !== undefined ||
    !root.startsWith(`${HOME}/`) ||
    linuxEngineIssue()
  )
    throw unavailable()
  requireBoxConfinement()
  await protectBoxHost()
  if (ownedPath(HOME, uid, true) !== 0o700 || ownedPath(SOCKET_DIR, uid, true) !== 0o700)
    throw unavailable()
  const bus = lstatSync(path.join(SOCKET_DIR, 'bus'))

  if (!bus.isSocket() || bus.uid !== uid) throw unavailable()
  protectedPath(cli, 0, false)
  protectedPath(root, uid, true)
  protectedPath(bundle, lstatSync(bundle).uid === 0 ? 0 : uid, true)
  const device = boxDevice(readSaved(root, uid), api)
  const file = agentProgram(bundle)
  const identity = { owner: device.userId, device: device.deviceId, server: device.apiUrl }
  const box = { cli, socketDir: SOCKET_DIR, installationId: device.installationId }
  const proof = await startBoxLiveProof(file, box)

  return new Promise<number>((resolve) => {
    const host = boxHost({
      device,
      current: () => {
        try {
          requireProtectedBoxHost()

          return sameDevice(boxDevice(readSaved(root, uid), api), device)
        } catch {
          return false
        }
      },
      engine: (current, notify) =>
        vpsEngine({
          file,
          root,
          identity,
          box,
          current,
          notify,
          read: readVpsVault(cli, root, identity, SOCKET_DIR),
        }),
      dial: dialBackend,
      stopped: () => resolve(EXIT_REVOKED),
    })

    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
      process.once(signal, () => {
        host.close()
        resolve(0)
      })
    host.resume()
  }).finally(() => proof.close())
}
