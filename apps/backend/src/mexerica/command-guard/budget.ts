// How much one call reads, in characters: a few times its own length, for the script in a
// `bash -c`, plus a fixed part. A command built to be read over and over asks instead.
import { programs } from './launchers'
import { UNKNOWN_FOLDER } from './paths'

const READ_CHARS = 128_000
const READ_TIMES = 8

export const ENDLESS = 'runs more commands inside it than can be followed'

export type Budget = { left: number }

export const budgetFor = (raw: string): Budget => ({ left: READ_CHARS + READ_TIMES * raw.length })

/** Takes from what is left to read; false once there is none. */
export function spend(budget: Budget, amount: number): boolean {
  budget.left -= amount

  return budget.left >= 0
}

/** The characters read again: once for each folder it may run in and place its program may start. */
export const rereads = (words: string[], folders: string[]) =>
  Math.max(0, folders.length * programs(words, UNKNOWN_FOLDER).length - 1) * words.join(' ').length
