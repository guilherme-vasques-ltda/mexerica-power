// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a computer answers to `status`: the open session and what it can do in it, or, on pause,
// only that the person holds it.
import { heldStatus } from './step-held.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { createBotInk } from './bot-ink.ts'
import type { SkybergaSessionController } from './session-controller.ts'
import type { Checks } from './step-held.ts'

type Computer = Pick<Checks, 'current'> & {
  runtime: { controller: Pick<SkybergaSessionController, 'grant' | 'snapshot' | 'subscribe'> }
  cloudConsent: () => boolean
  ink?: ReturnType<typeof createBotInk>
  steps?: object
  pointer?: boolean
  hold?: object
  openDownload?: object
  showResult?: object
}

export function deviceStatus(grant: SkybergaGrant, computer: Computer) {
  // Without a current grant only a held pause gets this far.
  if (!computer.current(grant)) return heldStatus(computer.runtime.controller, grant)
  const { cloudConsent, steps, pointer, hold, openDownload, showResult, ink } = computer

  return {
    grant,
    cloudConsent: cloudConsent(),
    // `recipients`: a message only goes to who the Bot named. The server asks for both.
    ...(steps && {
      steps: true,
      recipients: true,
      pointer: pointer ?? true,
      files: true,
      fileTexts: true,
    }),
    ...(steps && process.platform === 'darwin' && { settings: true }),
    ...(steps && grant.mode === 'act' && process.platform === 'win32' && { replaceText: true }),
    ...(steps && grant.mode === 'act' && process.platform === 'darwin' && { replaceField: true }),
    ...(steps && process.platform === 'darwin' && { windows: true }),
    ...(hold && { countdown: true }),
    ...(hold && grant.mode !== 'show' && process.platform === 'darwin' && { appQuestion: true }),
    ...(openDownload && { openDownload: true }),
    ...(steps && showResult && { stepResult: 1 }),
    ...(ink && { contractVersion: '1.5', inkEnabled: ink.supported(grant) }),
  }
}
