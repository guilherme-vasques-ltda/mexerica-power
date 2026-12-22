import { z } from 'zod'

// Characters nobody sees on screen (controls, zero-width marks, direction overrides, tag
// characters): with them, what a person copies could differ from what the card shows. Tab and line
// breaks are kept, and so are the joiners and direction marks that Hindi, Urdu and emoji need.
const HIDDEN_CHAR_RE =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u2028-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/u
const LINE_BREAK_RE = /[\r\n]/

export const hasHiddenCharacters = (text) => HIDDEN_CHAR_RE.test(text)

/** Text shown exactly as written: trimmed, with nothing invisible in it. */
export const plainTextSchema = (max) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((text) => !hasHiddenCharacters(text), {
      message: 'Remove invisible characters (controls, zero-width or direction overrides)',
    })

export const plainLineSchema = (max) =>
  plainTextSchema(max).refine((text) => !LINE_BREAK_RE.test(text), {
    message: 'Must be a single line',
  })

/**
 * Plain text as Markdown that reads the same: no link, image, HTML or code can come out of it, and
 * line breaks stay. An address written in full stays as it is, since the person can read it.
 */
export function escapeMarkdown(text) {
  return text
    .replaceAll('\\', '\\\\')
    .replace(/[`~*|]/gu, '\\$&')
    .replace(/<(?=[a-z/!?])/giu, '\\<')
    .replace(/\](?=[(:])/gu, '\\]')
    .replace(/\r\n?/gu, '\n')
    .replace(/(?<=[^\n])\n(?=[^\n])/gu, '  \n')
}
