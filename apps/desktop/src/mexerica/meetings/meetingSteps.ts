import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

import { readMeetingSteps } from '../../../../../packages/personal-areas/src/meeting-note.ts'

const normalize = (line: string) => line.normalize('NFC').trim().replace(/\s+/gu, ' ')

/** Quotes distinguish matching titles; the occurrence distinguishes identical lines. */
export function meetingSteps(body: string, heading: string) {
  const occurrences = new Map<string, number>()

  return readMeetingSteps(body.replaceAll('\r\n', '\n'), heading).map((step) => {
    const quote = normalize(step.quote)
      .replace(/^(?:"(.*)"|“(.*)”)$/u, '$1$2')
      .trim()
    const pair = JSON.stringify([normalize(step.text), quote])
    const occurrence = (occurrences.get(pair) ?? 0) + 1

    occurrences.set(pair, occurrence)

    return { ...step, id: bytesToHex(sha256(utf8ToBytes(`${pair}:${String(occurrence)}`))) }
  })
}
