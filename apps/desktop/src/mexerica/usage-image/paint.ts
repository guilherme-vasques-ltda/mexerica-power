import { isRtlLocale, locale, t } from '../../i18n'
import { mexericaLight } from '../theme/lightPalette'

import type { UsageImage } from './summary'

export const WIDTH = 1200
export const HEIGHT = 500

export function usageImageLabels(image: UsageImage) {
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })

  return {
    title: t('Team activity'),
    range: dates.formatRange(new Date(image.from), new Date(image.through)),
    count: image.activeDays.toLocaleString(locale),
    days: t('Days with activity'),
    distribution: t('Relative activity by day'),
  }
}

/** Draw only the shareable summary. The preview canvas itself is the exported image. */
export function paintUsageImage(canvas: HTMLCanvasElement, image: UsageImage) {
  const context = canvas.getContext('2d')

  if (!context) return false
  const {
    'surface.canvas': background,
    'action.primary': accent,
    'text.primary': primaryText,
    'text.secondary': secondaryText,
    'line.control': inactiveBar,
  } = mexericaLight

  if (
    typeof background !== 'string' ||
    typeof accent !== 'string' ||
    typeof primaryText !== 'string' ||
    typeof secondaryText !== 'string' ||
    typeof inactiveBar !== 'string'
  )
    return false
  const labels = usageImageLabels(image)
  const rtl = isRtlLocale(locale)
  const textStart = rtl ? WIDTH - 62 : 62
  const chartStart = rtl ? 62 : 564
  const chartWidth = WIDTH - 626
  const baseline = 366
  const step = chartWidth / image.distribution.length
  const labelStart = rtl ? chartStart + chartWidth : chartStart
  const say = (
    text: string,
    x: number,
    y: number,
    size: number,
    color: string,
    width: number,
    strong?: boolean,
  ) => {
    const font = (px: number) => `${strong ? 600 : 400} ${px}px system-ui, sans-serif`

    context.font = font(size)
    // A long translation gets smaller letters, not squeezed ones.
    const wide = context.measureText(text).width

    if (wide > width) context.font = font(Math.floor((size * width) / wide))
    context.fillStyle = color
    context.fillText(text, x, y, width)
  }

  context.direction = rtl ? 'rtl' : 'ltr'
  context.textAlign = 'start'
  context.fillStyle = background
  context.fillRect(0, 0, WIDTH, HEIGHT)
  context.fillStyle = accent
  context.fillRect(rtl ? textStart - 32 : textStart, 62, 32, 5)
  say(labels.title, textStart, 123, 42, primaryText, 459, true)
  say(labels.range, textStart, 175, 27, secondaryText, 459)
  say(labels.count, textStart, 341, 132, primaryText, 459, true)
  say(labels.days, textStart, 411, 29, secondaryText, 459)
  say(labels.distribution, labelStart, 411, 29, secondaryText, chartWidth)

  for (const [index, activity] of image.distribution.entries()) {
    const column = rtl ? image.distribution.length - 1 - index : index
    const height = activity > 0 ? Math.max(11, Math.round(activity * 225)) : 6

    context.fillStyle = activity > 0 ? accent : inactiveBar
    context.beginPath()
    context.roundRect(chartStart + step * column + 2, baseline - height, step - 5, height, 3)
    context.fill()
  }

  return true
}
