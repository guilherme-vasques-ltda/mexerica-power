import { Image as ImageIcon } from 'lucide-react'

import { t } from '../../i18n'

/** In place of an SVG file that is still being read, or that cannot be shown. */
export function SvgMissing({ name, isPending }: { name: string; isPending: boolean }) {
  return (
    <span
      role={isPending ? 'status' : 'img'}
      aria-label={isPending ? t('Loading {name}', { name }) : t('Preview unavailable')}
      title={isPending ? undefined : t('Preview unavailable')}
      className="flex h-full w-full items-center justify-center text-tertiary"
    >
      <ImageIcon className="h-5 w-5" />
    </span>
  )
}
