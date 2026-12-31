import clsx from 'clsx'

import { AVATAR_GRADIENTS, avatarGradient } from '../../../lib/avatarPalette'

/** Small flat citrus segment, in the palette's own tokens, chosen by the project's id. */
const FILLS = ['fill-line-brand', 'fill-status-success', 'fill-data-1'] as const

function gomoFill(projectId: string) {
  return FILLS[AVATAR_GRADIENTS.indexOf(avatarGradient(projectId)) % FILLS.length]
}

export function ProjectGomo({
  projectId,
  className = 'size-8',
}: {
  projectId: string
  className?: string
}) {
  return (
    <svg
      className={clsx('shrink-0', className)}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3 11h26a13 13 0 0 1-26 0Z" className={gomoFill(projectId)} />
      <path
        d="M6 13h8.6v8.2A10 10 0 0 1 6 13Zm11.4 0H26a10 10 0 0 1-8.6 8.2Z"
        className="fill-avatar-white/60"
      />
      <path d="M16 10c0-4 2.6-6.4 7-6.6C22.8 7.6 20.4 10 16 10Z" className="fill-status-success" />
    </svg>
  )
}
