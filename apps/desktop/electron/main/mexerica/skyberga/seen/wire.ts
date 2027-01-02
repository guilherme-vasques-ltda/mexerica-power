// Ties the two steps about what has no name to this desktop's gate, executor, bar and helpers.
import { randomUUID } from 'node:crypto'

import { powerMonitor } from 'electron'

import { isActionIntent } from '../../../../../../../packages/skyberga/src/v1.3.ts'
import { actionOutcome } from '../../../skyberga/live/live-tool-bridge.ts'
import { refused, toolDone } from '../../../skyberga/live/live-transport.ts'
import { windowSelector } from '../driver-window.ts'
import { watchScreenAway } from '../screen-away.ts'
import { placeOf } from '../window-view.ts'

import { createSeenFlow } from './flow.ts'
import { cutPicture, shrinkPicture } from './images.ts'
import { createSeenPictures } from './pictures.ts'
import { isSeenStep } from './seen-step.ts'
import { createTakePicture, readForPicture } from './take-picture.ts'

import type { SkybergaGrant } from '../../../../../../../packages/skyberga/src/v1.3.ts'
import type { ToolOutcome } from '../../../skyberga/live/live-transport.ts'
import type { createDesktopSession } from '../desktop-session.ts'
import type { LiveDirectStep } from '../live-direct-step.ts'

type Core = NonNullable<ReturnType<typeof createDesktopSession>>

export function wireSeen(core: Core) {
  const { driver, runtime } = core
  const pictures = createSeenPictures()
  const screen = watchScreenAway(powerMonitor, pictures.drop)
  const reading = {
    checkCapture: runtime.checkCapture,
    away: screen.away,
    snapshot: (...[read, signal]: Parameters<Parameters<typeof readForPicture>[0]['snapshot']>) =>
      driver.snapshot(read, signal),
  }
  const flow = createSeenFlow({
    pictures,
    consent: core.seenConsent,
    hold: core.hold,
    read: readForPicture(reading),
    take: createTakePicture({
      ...reading,
      pictures,
      look: core.sight,
      capture: core.windowPicture,
      shrink: shrinkPicture,
    }),
    async words({ window_id: windowId, pid: appPid, surfaceIdentity: identity }, near, signal) {
      const found = await core.ocr(
        { windowId, appPid, identity },
        signal,
        () => !signal.aborted,
        false,
        near,
      )

      return found.ok ? found.labels : null
    },
    cut: cutPicture,
    async named(at, { snapshot, content }, grant, turnId) {
      const window = {
        windowId: snapshot.window_id,
        appPid: snapshot.pid,
        identity: snapshot.surfaceIdentity,
      }
      const metadata = driver.metadata(window)
      const requestId = randomUUID()
      const intent = metadata && {
        grant,
        requestId,
        browser: null,
        action: 'click',
        args: { button: 'left' },
        target: windowSelector(metadata, 'seen-click'),
      }

      if (!isActionIntent(intent)) return 'target_changed'
      try {
        const outcome = actionOutcome(
          await core.pointed.at(
            requestId,
            at,
            () => runtime.submit(intent, turnId),
            (now) => now.surfaceIdentity === window.identity && placeOf(now) === content,
          ),
        )

        if (outcome.ok) return 'done'

        return outcome.reason === 'unconfirmed' || outcome.reason === 'locked'
          ? outcome.reason
          : 'target_changed'
      } finally {
        runtime.finishTurn(grant, turnId)
      }
    },
    send: runtime.quickInput,
    changed: core.pressChanged,
  })

  return {
    ...flow,
    dispose() {
      screen.dispose()
      flow.drop()
    },
    offered: () => process.platform === 'darwin' && core.seenConsent.on() && core.screenAllowed(),
    /** Any other step leaves the picture behind. */
    guard:
      <Rest extends unknown[]>(
        direct: (
          step: LiveDirectStep,
          grant: SkybergaGrant,
          signal: AbortSignal,
          ...rest: Rest
        ) => Promise<ToolOutcome>,
      ) =>
      async (
        step: LiveDirectStep,
        grant: SkybergaGrant,
        signal: AbortSignal,
        ...rest: Rest
      ): Promise<ToolOutcome> => {
        if (!isSeenStep(step)) {
          flow.drop()

          return direct(step, grant, signal, ...rest)
        }
        const result = await flow.run(step, grant, signal)

        return result === 'done' ? toolDone : refused(result)
      },
  }
}

export type SkybergaSeen = ReturnType<typeof wireSeen>
