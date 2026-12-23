// The person's silence as the server keeps it (MEP-1773), read the same way by the main process
// and the window.
import { NOTICE_KINDS, SILENCED_BY_HAND } from '../../../../packages/notice-rule/src/notice-rule.ts'

import type {
  NoticeKind,
  SilenceChoice,
  SilencedUntil,
} from '../../../../packages/notice-rule/src/notice-rule.ts'

export const NOTICE_SILENCE_PATH = '/mexerica-silence'

/** An older server does not keep a silence, so nothing offers it. */
export type NoticeSilence = { supported: false } | { supported: true; silencedUntil: SilencedUntil }

export type NoticeSilenceRequest =
  { type: 'read' } | { type: 'set'; choice: SilenceChoice | 'off'; timeZone: string }

export type NoticeSilenceWindowApi = {
  mexericaNoticeSilence(request: NoticeSilenceRequest): Promise<NoticeSilence>
}

/** Anything the server did not write as a silence reads as none. */
export function readNoticeSilence(value: unknown): NoticeSilence {
  const until = (value as { silencedUntil?: unknown } | null)?.silencedUntil
  const known =
    typeof until === 'string' && (until === SILENCED_BY_HAND || !Number.isNaN(Date.parse(until)))

  return { supported: true, silencedUntil: known ? until : null }
}

/** The kind the window named; one this app does not know is `other`. */
export function noticeKindOf(value: unknown): NoticeKind {
  return NOTICE_KINDS.find((kind) => kind === value) ?? 'other'
}
