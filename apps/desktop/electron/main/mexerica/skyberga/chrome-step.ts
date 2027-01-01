// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What work in the person's Chrome needs from this computer: the question before a send, and
// opening a file it downloaded.
import { isBarDestination, WORK_KINDS } from '../../../../../../packages/skyberga/src/bar.ts'
import { previewLocked } from './preview-lock.ts'
import { readDownload } from './open-download.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { SkybergaHold } from './hold.ts'
import type { OpenDownload } from './open-download.ts'
import type { createSkybergaRuntime } from './runtime.ts'

type Deps = {
  runtime: Pick<ReturnType<typeof createSkybergaRuntime>, 'controller' | 'checkOpen'>
  hold?: Pick<SkybergaHold, 'wait'>
  openDownload?: OpenDownload
}

/** Shorter than the server waits, so the bar never asks about a send nobody waits for. */
const WAIT_MS = 15_000
const MAX_WAIT_MS = 60_000

export async function chromeStep(deps: Deps, grant: SkybergaGrant, body: Record<string, unknown>) {
  const session = deps.runtime.controller.signalFor(grant)

  if (!session) return null
  if (body.op === 'open-download') {
    const file = readDownload(body.file)

    if (!deps.openDownload || !file || grant.mode === 'show') return null

    return deps.runtime.checkOpen(grant).kind === 'allowed'
      ? deps.openDownload(file, session)
      : null
  }
  if (previewLocked()) return 'notice_unavailable'
  const what = WORK_KINDS.find((kind) => kind === body.what)
  const { to } = body

  if (!deps.hold || !what || !(to === null || isBarDestination(to))) return null
  // A server from before the question says nothing, and waits less.
  const waitMs =
    typeof body.waitMs === 'number' && body.waitMs > 0
      ? Math.min(body.waitMs, MAX_WAIT_MS)
      : WAIT_MS
  const held = await deps.hold.wait(
    grant,
    { kind: 'send', what, to },
    AbortSignal.any([session, AbortSignal.timeout(waitMs)]),
  )

  return held !== null && typeof held === 'object' ? 'go' : held
}
