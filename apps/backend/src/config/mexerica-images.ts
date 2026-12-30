import { bool, boundedInt } from './env'

/**
 * One image from a text, on each person's own fal.ai key (MEP-1599). On by default: without a key
 * the person saved and a Bot they let in, nothing is offered to any Bot. It needs MEXERICA_BOT_STORAGE,
 * where the image is kept. False is the emergency switch: nothing is offered, confirmed or fetched.
 */
export type MexericaImagesSettings = {
  enabled: boolean
  /** Images one Bot may send per day (UTC). */
  perDay: number
}

export function mexericaImagesConfig(): MexericaImagesSettings {
  return {
    enabled: bool('MEXERICA_IMAGES', true),
    perDay: boundedInt('MEXERICA_IMAGES_PER_DAY', 10, { min: 1, max: 500 }),
  }
}

/** Requests of its own one Bot may send to fal.ai per day (UTC) on its maker's key, once let in. */
export const falRequestsPerDay = () =>
  boundedInt('MEXERICA_FAL_REQUESTS_PER_DAY', 50, { min: 1, max: 500 })
