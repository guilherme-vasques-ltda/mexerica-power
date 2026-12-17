import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import { t } from '../../i18n.ts'

import { pauseScreen } from './screen-interlock.ts'
import { needsSystem, workspacePresence } from './workspace-presence.ts'
import { nativePins } from './workspace-test-build.ts'

type Addon = {
  publicKey: () => Buffer
  sign: (digest: Buffer, summary: string) => Promise<Buffer>
  cancel: () => void
  remove: () => boolean
}
const denied = () => new Error('System approval unavailable.')
let gate: ReturnType<typeof workspacePresence> | undefined
let installed: Addon | undefined

function reportChange(error: unknown): never {
  if ((error as { code?: unknown } | null)?.code === 'ERR_MAC_APPROVAL_CHANGED') {
    void import('../../../app-dialog.ts')
      .then(({ showAppDialog }) =>
        showAppDialog(null, {
          title: t('Approval'),
          message: t('The Mac approval key changed. No action was taken.'),
        }),
      )
      .catch(() => {})
  }
  throw denied()
}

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
  const loaded = lstatSync(file)

  if (loaded.ino !== stat.ino || loaded.dev !== stat.dev || loaded.ctimeMs !== stat.ctimeMs)
    throw denied()

  gate = workspacePresence({
    publicKey: () => addon.publicKey(),
    cancel: () => addon.cancel(),
    sign: (message, summary) => addon.sign(createHash('sha256').update(message).digest(), summary),
  })
  installed = addon

  return gate
}

export async function pilotKey(
  directory: string,
  owner: string,
  remove: boolean,
  signal: AbortSignal,
) {
  if (!owner || process.platform !== 'darwin' || !nativePins) throw denied()
  signal.throwIfAborted()
  if (remove && !gate) throw denied()
  const action = remove ? t('Remove key') : t('Test')
  const hash = createHash('sha256')
    .update(JSON.stringify(['pilot-key', remove, owner]))
    .digest('hex')
  const verify = await systemApproval(
    directory,
    { kind: 'account', ownerTurn: true, ownDevice: true },
    { owner, hash, root: 'Mexerica Piloto', action },
    signal,
    false,
  )

  if (!verify || signal.aborted) throw denied()
  verify()
  if (!remove) return
  if (!installed?.remove()) throw denied()
  gate = undefined
  installed = undefined
}

export async function systemApproval(
  directory: string,
  effect: Parameters<typeof needsSystem>[0],
  request: { owner: string; hash: string; root: string; action: string },
  signal: AbortSignal,
  driverActive: boolean,
) {
  if (process.platform !== 'darwin' || !needsSystem(effect, driverActive)) return
  const signer = await Promise.resolve()
    .then(() => load(directory))
    .catch(reportChange)
  const message = {
    owner: request.owner,
    hash: request.hash,
    summary: `${t('This computer')} · ${request.root} · ${request.action}`,
  }
  const resume = pauseScreen()
  const proof = await signer.ask(message, signal).catch(reportChange).finally(resume)

  return () => {
    if (!signer.consume(proof, message)) throw denied()
  }
}
