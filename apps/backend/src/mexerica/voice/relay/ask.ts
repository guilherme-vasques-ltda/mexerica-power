import type { Field } from './reading'

/** One thing the Bot waits on the person for, and what an answer to it is. */

/** `yesno` takes a clear yes or no; `open` takes the person's words too; `screen` is only told. */
export type Ask = {
  id: string
  /** Everything it asks: when it changes, it is another ask. */
  key: string
  kind: 'yesno' | 'open' | 'screen'
  title: string
  /** All it will run with, from the server's own record of it. */
  fields?: Field[]
  choices?: string[]
  /** A question or a form whose answer is an approval, though it takes more than a yes or no. */
  approval?: true
  /** What the person asked for in this call, read back to them: no Bot's approval, so their yes counts in the car too. */
  own?: true
  /** For the screen because the call cannot read it whole. */
  unread?: true
}

/**
 * `yes` or `no` when the words are one, and the words themselves. `refused` is a no to the whole ask,
 * never to one field of it.
 */
export type Said = { verdict: 'yes' | 'no' | 'other'; words: string; refused?: true }
export type Outcome = 'taken' | 'unclear' | 'changed'

export type Reply = (said: Said) => Promise<boolean | 'unclear'>
export type Known = Omit<Ask, 'key'> & { rev?: unknown; reply: Reply }

/** Calls one of the app's own routes as the person who opened the call. */
export type AsPerson = (path: string, body: object) => Promise<boolean>

export const yesNo =
  (reply: (yes: boolean) => Promise<boolean>): Reply =>
  (said) =>
    said.verdict === 'other' ? Promise.resolve('unclear') : reply(said.verdict === 'yes')

export const never: Reply = () => Promise.resolve(false)
