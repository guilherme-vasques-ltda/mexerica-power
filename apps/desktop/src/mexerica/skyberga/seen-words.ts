// The question about a place with no name, and what each of its buttons says.
import type { BarEnding } from '../../../../../packages/skyberga/src/bar.ts'

export const SEEN_QUESTION = {
  picture: 'Send a picture of the window to the AI?',
  press: 'This button has no name. Press it?',
  point: 'Click this spot?',
} as const

export const SEEN_ANSWERS = {
  picture: ['Don’t send|picture', 'Send picture'],
  press: ['Don’t press|button', 'Press|button'],
  point: ['Don’t click|spot', 'Click|spot'],
} as const

export type SeenKind = keyof typeof SEEN_QUESTION
export const isSeenKind = (kind: BarEnding['kind']): kind is SeenKind => kind in SEEN_QUESTION
