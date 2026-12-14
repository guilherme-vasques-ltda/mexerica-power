import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import { t } from '../../i18n.ts'

import { needsSystem, workspacePresence } from './workspace-presence.ts'
import { nativePins } from './workspace-test-build.ts'

type Addon = {
  publicKey: () => Buffer
  sign: (digest: Buffer, summary: string) => Promise<Buffer>
  cancel: () => void
}
const denied = () => new Error('System approval unavailable.')
let gate: ReturnType<typeof workspacePresence> | undefined

function load(directory: string) {
  if (gate) return gate
  const file = path.join(directory, 'mac-approval.node')
  const stat = lstatSync(file)

  if (
    process.platform !== 'darwin' ||
    !nativePins ||
    !stat.isFile() ||
    stat.nlink !== 1 ||
    stat.size > 2 ** 22 ||
    stat.mode & 0o022 ||
    realpathSync(file) !== file ||
    createHash('sha256').update(readFileSync(file)).digest('hex') !==
      nativePins['mac-approval.node']
  )
    throw denied()
  const addon = createRequire(file)(file) as Addon

  gate = workspacePresence({
    publicKey: () => addon.publicKey(),
    cancel: () => addon.cancel(),
    sign: (message, summary) => addon.sign(createHash('sha256').update(message).digest(), summary),
  })

  return gate
}

export async function systemApproval(
  directory: string,
  effect: Parameters<typeof needsSystem>[0],
  request: { owner: string; hash: string; root: string; action: string },
  signal: AbortSignal,
  driverActive: boolean,
) {
  if (process.platform !== 'darwin' || !needsSystem(effect, driverActive)) return
  const signer = load(directory)
  const message = {
    owner: request.owner,
    hash: request.hash,
    summary: `${t('This computer')} · ${request.root} · ${request.action}`,
  }
  const proof = await signer.ask(message, signal)

  return () => {
    if (!signer.consume(proof, message)) throw denied()
  }
}
