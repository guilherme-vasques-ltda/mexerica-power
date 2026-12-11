// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//
// The WhatsApp bridge as a separate component (MEP-397, license option A): the GPL-3.0
// program is not in this app's installer or bundle. It is downloaded on this computer only
// when a WhatsApp stream is first opened, pinned by version and checksum below, verified
// before anything runs, and kept beside its license and source note. A file that does not
// match its pin is refused, never replaced silently and never run.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

export const WHATSAPP_BRIDGE_VERSION = '0.1.0'
export const WHATSAPP_BRIDGE_HOST_SHA256 =
  'c0551c6b6733f55a8160e7b631c06d9489802ebe3dcbcdf3ac81f37bcb4c0762'
export const WHATSAPP_BRIDGE_LICENSE_SHA256 =
  '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986'
export const WHATSAPP_BRIDGE_BASE = `https://download.mexerica.app/desktop/stable/whatsapp-bridge/${WHATSAPP_BRIDGE_VERSION}`
export const WHATSAPP_BRIDGE_SOURCE =
  'https://github.com/guilherme-vasques-ltda/mexerica-power/tree/main/apps/whatsapp-bridge'

const MAX_COMPONENT_BYTES = 32 * 1024 * 1024

export const whatsappBridgeRoot = (home = homedir()) =>
  path.join(home, '.mexerica', 'whatsapp-bridge')

export const whatsappComponentDir = (
  root = path.join(whatsappBridgeRoot(), 'component', WHATSAPP_BRIDGE_VERSION),
) => root

const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal },
) => Promise<{
  ok: boolean
  status: number
  arrayBuffer(): Promise<ArrayBuffer>
}>

/** Fetches one pinned file into place, or verifies the one already there. Nothing else runs. */
async function verifiedFile(
  target: string,
  url: string,
  pin: string,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<void> {
  if (existsSync(target)) {
    if (sha256(readFileSync(target)) === pin) return
    throw new Error(`WhatsApp bridge component at ${target} does not match its pinned checksum`)
  }
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) }).catch(() => {
    throw new Error(`could not download the WhatsApp bridge component from ${url}`)
  })

  if (!response.ok)
    throw new Error(`WhatsApp bridge component download answered HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())

  if (bytes.length > MAX_COMPONENT_BYTES) throw new Error('WhatsApp bridge component is too large')
  if (sha256(bytes) !== pin) {
    throw new Error('downloaded WhatsApp bridge component does not match its pinned checksum')
  }
  mkdirSync(path.dirname(target), { mode: 0o700, recursive: true })
  const temp = `${target}.tmp-${String(process.pid)}`

  writeFileSync(temp, bytes, { mode: 0o600 })
  renameSync(temp, target)
}

/**
 * The bridge program on this computer: downloaded once, verified by pinned checksum each
 * time, with its GPL license and a source note beside it. Rejects — and runs nothing — when
 * the download or a checksum fails.
 */
export type ComponentPins = { hostSha256?: string; licenseSha256?: string; base?: string }

export async function ensureWhatsappBridgeComponent(
  dir = whatsappComponentDir(),
  fetchImpl: FetchLike = fetch,
  timeoutMs = 60_000,
  pins: ComponentPins = {},
): Promise<string> {
  const host = path.join(dir, 'host.mjs')
  const base = pins.base ?? WHATSAPP_BRIDGE_BASE

  await verifiedFile(
    host,
    `${base}/host.mjs`,
    pins.hostSha256 ?? WHATSAPP_BRIDGE_HOST_SHA256,
    fetchImpl,
    timeoutMs,
  )
  await verifiedFile(
    path.join(dir, 'LICENSE'),
    `${base}/LICENSE`,
    pins.licenseSha256 ?? WHATSAPP_BRIDGE_LICENSE_SHA256,
    fetchImpl,
    timeoutMs,
  )
  const source = path.join(dir, 'SOURCE.txt')

  if (!existsSync(source)) {
    mkdirSync(dir, { mode: 0o700, recursive: true })
    writeFileSync(
      source,
      [
        `Mexerica WhatsApp bridge ${WHATSAPP_BRIDGE_VERSION} (GPL-3.0-only).`,
        `Source code: ${WHATSAPP_BRIDGE_SOURCE}`,
        'The full license text is in LICENSE beside this file.',
        '',
      ].join('\n'),
      { mode: 0o600 },
    )
  }

  return host
}
