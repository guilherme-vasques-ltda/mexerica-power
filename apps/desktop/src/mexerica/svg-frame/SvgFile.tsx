import { SvgFrame } from './SvgFrame'
import { SvgMissing } from './SvgMissing'
import { useSvgFile } from './useSvgFile'

import type { SvgSource } from './useSvgFile'

/** An SVG someone sent, drawn in the isolated frame. It takes no click: what holds it does. */
export function SvgFile({
  source,
  name,
  className,
}: {
  source: SvgSource
  name: string
  className?: string
}) {
  const { svg, isPending, onStuck } = useSvgFile(source)

  if (!svg) return <SvgMissing name={name} isPending={isPending} />

  return (
    <span aria-hidden inert className="pointer-events-none block h-full w-full">
      <SvgFrame svg={svg} title={name} className={className} onStuck={onStuck} />
    </span>
  )
}
