import { sky } from './copy.ts'
import { useContentSize } from './hud-shell-hooks.ts'
import { PillFace } from './PillFace'
import { usePillWidth } from './usePillWidth.ts'

const VIEW = { phase: 'ready', mascot: 'livre' } as const

/** What a click shows at once, while the server is asked for her conversation. Nothing to press yet. */
export function OpeningPill({
  onContentSize,
}: {
  onContentSize: (size: { width: number; height: number }) => void
}) {
  const root = useContentSize(onContentSize)
  const { slot, row } = usePillWidth()

  return (
    <div ref={root} data-skyberga-hud className="flex w-max flex-col items-center">
      <section
        aria-label={sky('Skyberga')}
        data-skyberga-bar="opening"
        className="font-sans text-[13px] text-main"
      >
        <div ref={slot} className="flex justify-center">
          <div className="skyberga-pill h-9 select-none rounded-full border bg-surface-raised">
            <div ref={row} className="flex h-full w-max items-center gap-2 pe-3 ps-0.5">
              <PillFace view={VIEW} />
              <b role="status" className="whitespace-nowrap font-bold">
                {sky('Opening')}
              </b>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
