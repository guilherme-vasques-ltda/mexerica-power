// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The server asks the person, on the bar of this Mac, for access to Reminders, Calendar or Notes, and
// before it changes or deletes something there. No answer in time is a no.
import { isBarApp } from '../../../../../../packages/skyberga/src/bar.ts'
import { previewLocked } from './preview-lock.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { HoldFor, SkybergaHold } from './hold.ts'
import type { createSkybergaRuntime } from './runtime.ts'

type Deps = {
  runtime: { controller: Pick<ReturnType<typeof createSkybergaRuntime>['controller'], 'signalFor'> }
  hold?: Pick<SkybergaHold, 'wait'>
}

/** As much of a title as the bar shows in one line. */
const TITLE_MAX = 60

function shownTitle(title: unknown): string | null {
  if (typeof title !== 'string') return null
  const plain = Array.from(title.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim())

  return plain.length > TITLE_MAX
    ? `${plain
        .slice(0, TITLE_MAX - 1)
        .join('')
        .trimEnd()}…`
    : plain.join('') || null
}

function asked({ ask, app, title }: Record<string, unknown>): HoldFor | null {
  if (!isBarApp(app)) return null
  if (ask === 'access') return { kind: 'app_access', what: 'other', to: app }
  const to = shownTitle(title)

  return to && (ask === 'change' || ask === 'delete') ? { kind: ask, what: 'other', to } : null
}

export async function appQuestion(deps: Deps, grant: SkybergaGrant, body: Record<string, unknown>) {
  const session = deps.runtime.controller.signalFor(grant)
  const question = asked(body)

  if (!session || !deps.hold || !question || grant.mode === 'show' || previewLocked()) return null
  const held = await deps.hold.wait(grant, question, session)

  if (held === 'cancelled') return 'no'

  return held !== null && typeof held === 'object' ? 'yes' : null
}
