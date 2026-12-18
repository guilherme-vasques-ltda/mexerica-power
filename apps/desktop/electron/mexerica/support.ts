// The report card's calls (MEP-991). The app's version and platform go along only when the person
// presses Send; the card shows them first, from the same values.
import {
  isJpeg,
  MAX_REPORT_IMAGES,
  NO_SUPPORT,
  parseSupportCapabilities,
  parseSupportReport,
  REPORT_MAX_BYTES,
} from '../../shared/mexerica/support.ts'
import { callJson } from '../agent/http.ts'
import { CLIENT_VERSION_VALUE } from '../client-version.ts'

import type { SupportCapabilities, SupportFacts } from '../../shared/mexerica/support.ts'

const ROOT = '/agent/mexerica-support'
const ID = /^[0-9a-f]{24}$/u

const reportPath = (id: string, rest = '') => {
  if (!ID.test(id)) throw new Error('Invalid report')

  return `${ROOT}/reports/${id}${rest}`
}

/** What leaves with a sent report besides its text: the app's version and the platform. */
export function supportFacts(
  client: string = CLIENT_VERSION_VALUE,
  platform: string = process.platform,
): SupportFacts {
  return {
    client: /\/\d/.test(client) ? client.replace(/^nuphos-/i, 'mexerica-') : null,
    platform: platform === 'darwin' ? 'macos' : platform === 'win32' ? 'windows' : 'linux',
  }
}

/** What the server announces; an old server, a flag turned off or any failure hides the card. */
export async function readSupportCapabilities(): Promise<SupportCapabilities> {
  try {
    return parseSupportCapabilities(await callJson('GET', `${ROOT}/capabilities`))
  } catch {
    return NO_SUPPORT
  }
}

/** The screenshots the person marked, checked again here: JPEG only, three at most, 1 MB. */
export function sendImages(images: unknown): string[] {
  if (images === undefined) return []
  if (!Array.isArray(images) || images.length > MAX_REPORT_IMAGES) throw new Error('Invalid images')
  let total = 0

  return images.map((image: unknown) => {
    if (typeof image !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/u.test(image))
      throw new Error('Invalid images')
    const bytes = Buffer.from(image, 'base64')

    total += bytes.length
    if (!isJpeg(bytes) || total > REPORT_MAX_BYTES) throw new Error('Invalid images')

    return image
  })
}

/** The support card's IPC channels, spread into the app's (agent-channels.ts). */
export const supportChannels = {
  'mexerica:supportCapabilities': () => readSupportCapabilities(),
  'mexerica:supportFacts': () => supportFacts(),
  'mexerica:supportReport': async (_e: unknown, id: string) =>
    parseSupportReport(await callJson('GET', reportPath(id))),
  'mexerica:supportDecide': async (
    _e: unknown,
    id: string,
    decision: 'send' | 'dismiss',
    images?: unknown,
  ) => {
    if (decision !== 'send' && decision !== 'dismiss') throw new Error('Unknown decision')
    const marked = decision === 'send' ? sendImages(images) : []

    return parseSupportReport(
      await callJson(
        'POST',
        reportPath(id, `/${decision}`),
        decision === 'send'
          ? { platform: supportFacts().platform, ...(marked.length ? { images: marked } : {}) }
          : {},
      ),
    )
  },
}
