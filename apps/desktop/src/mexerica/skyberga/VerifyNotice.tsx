// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Read-only HUD verification notice (Phase 4). Shows "Done" only with confirmed evidence;
// otherwise states it could not confirm and explains why. Never emits clicks or keys.
import { sky } from './copy.ts'

import type { VerifyErrorCode } from '../../../../../packages/skyberga/src/v1.5.ts'
import type { SkyKey } from './copy.ts'

export type VerifyHudNotice = {
  confirmed: boolean
  code?: VerifyErrorCode
}

const VERIFY_CODE_COPY: Readonly<Record<VerifyErrorCode, SkyKey>> = Object.freeze({
  verify_unconfirmed: 'Could not confirm it finished — check the screen.',
  verify_failed: 'The expected change did not appear on the target window.',
  plan_aborted: 'Stopped because an unexpected dialog or window change appeared.',
  plan_step_failed: 'Stopped because a step did not produce the expected result.',
})

export function VerifyNotice({ notice }: { notice: VerifyHudNotice }) {
  const headline: SkyKey = notice.confirmed
    ? 'Done'
    : 'Could not confirm it finished — check the screen.'
  const detail =
    !notice.confirmed && notice.code && notice.code !== 'verify_unconfirmed'
      ? VERIFY_CODE_COPY[notice.code]
      : null

  return (
    <div
      role="status"
      aria-live="polite"
      data-verify-confirmed={notice.confirmed ? 'true' : 'false'}
      className="mx-3 mb-2 rounded-xl border border-line-control bg-surface-subtle px-3 py-2 text-xs text-main"
    >
      <div className="font-medium">{sky(headline)}</div>
      {detail && <div className="mt-0.5 text-muted">{sky(detail)}</div>}
    </div>
  )
}
