import { Button } from '../../components/ui/button'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { sky } from './copy.ts'

import type { SkyKey } from './copy.ts'

/**
 * What a window shows when it has no way to reach main. It says so and offers the way out.
 * There is no session to draw and none is made up: no sample state, no sample apps, no switch
 * that would look as if it worked.
 */
export function SkybergaUnavailable({
  title = 'Skyberga is not available here',
  onClose,
}: {
  title?: SkyKey
  onClose?: () => void
}) {
  return (
    <section
      role="alert"
      data-skyberga-unavailable
      className="flex w-[392px] max-w-full items-start gap-3 rounded-[18px] border border-line-control bg-surface-sheet p-3 font-sans text-main"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-avatar-sand">
        <MexeriquinhaImage art="berga" state="erro" size={36} className="size-9 object-contain" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-bold leading-5">{sky(title)}</p>
        <p className="text-[12px] leading-4 text-secondary">
          {sky('This window is not connected to Mexerica on this Mac. Nothing is running.')}
        </p>
      </div>
      {onClose && (
        <Button
          variant="secondary"
          size="sm"
          className="h-[30px] shrink-0"
          onClick={() => onClose()}
        >
          {sky('Close')}
        </Button>
      )}
    </section>
  )
}
