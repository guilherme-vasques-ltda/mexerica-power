import clsx from 'clsx'

import { t } from '../../i18n'

import { SvgFile } from './SvgFile'

import type { SvgSource } from './useSvgFile'

/** An SVG file in place; a click opens it full size. */
export function SvgButton({
  source,
  name,
  className,
  onOpen,
}: {
  source: SvgSource
  name: string
  /** Its size: the frame has none of its own. */
  className: string
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={name}
      aria-label={t('Preview {name}', { name })}
      className={clsx(
        'block cursor-zoom-in overflow-hidden rounded-lg border border-line-control bg-surface-sheet',
        className,
      )}
    >
      <SvgFile source={source} name={name} className="h-full w-full" />
    </button>
  )
}
