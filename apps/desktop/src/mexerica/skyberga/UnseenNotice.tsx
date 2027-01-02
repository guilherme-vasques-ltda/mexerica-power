// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'

import type { PointAct } from './PointHelp'

/** A message was left to the person, as macOS does not let Skyberga see what goes with it. */
export function UnseenNotice({ onAct }: { onAct: (act: PointAct) => void }) {
  return (
    <div data-bar-unseen className="flex flex-col gap-2 px-3 py-2.5 text-[13px] leading-[18px]">
      <p role="alert" className="break-words text-main">
        {sky(
          'I can’t see whether something goes with the message. Allow Screen Recording, or send it yourself.',
        )}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={() => onAct('seen')}>
          {sky('Got it')}
        </Button>
        <Button size="sm" onClick={() => onAct('fix')}>
          {sky('Open System Settings')}
        </Button>
      </div>
    </div>
  )
}
