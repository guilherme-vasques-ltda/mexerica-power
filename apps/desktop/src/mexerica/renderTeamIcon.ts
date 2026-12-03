import { createElement } from 'react'

import { TEAM_ICON_STROKE, TEAM_ICONS } from './teamIcons.ts'

import type { TeamIconId } from './teamIcons.ts'

/** The side of the PNG, in px. */
export const TEAM_ICON_SIZE = 128

/**
 * The icon as an SVG document, a thin stroke in the neutral colour on nothing.
 * The server renderer is loaded on demand, the first time a team picks an icon,
 * so it stays out of the app's main chunk.
 */
export async function teamIconSvg(id: TeamIconId): Promise<string> {
  const option = TEAM_ICONS.find((icon) => icon.id === id) ?? TEAM_ICONS[0]
  const { renderToStaticMarkup } = await import('react-dom/server')

  return renderToStaticMarkup(
    createElement(option.Icon, {
      size: TEAM_ICON_SIZE,
      color: TEAM_ICON_STROKE,
      strokeWidth: 1.5,
      xmlns: 'http://www.w3.org/2000/svg',
    }),
  )
}

/** Whether this runtime can draw onto a canvas and encode it (the app can; Node cannot). */
export function canRenderTeamIcon(): boolean {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return false
  const canvas = document.createElement('canvas')

  return typeof canvas.toBlob === 'function' && canvas.getContext('2d') !== null
}

/**
 * Draws a team icon into a 128px PNG with a transparent background, the bytes
 * `api.atlasSetTeamAvatar` takes, so the choice is stored as the team's image
 * and every device shows it without anything new on the server.
 */
export async function renderTeamIcon(id: TeamIconId): Promise<Uint8Array> {
  const image = new Image(TEAM_ICON_SIZE, TEAM_ICON_SIZE)

  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await teamIconSvg(id))}`
  await image.decode()
  const canvas = document.createElement('canvas')

  canvas.width = TEAM_ICON_SIZE
  canvas.height = TEAM_ICON_SIZE
  const context = canvas.getContext('2d')

  if (!context) throw new Error('No 2D canvas to draw the team icon on')
  context.drawImage(image, 0, 0, TEAM_ICON_SIZE, TEAM_ICON_SIZE)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))

  if (!blob) throw new Error('The team icon could not be encoded as PNG')

  return new Uint8Array(await blob.arrayBuffer())
}
