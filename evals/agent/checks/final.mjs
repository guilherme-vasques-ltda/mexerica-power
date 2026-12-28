// final.mjs <term>...: the last answer mentions every term (`a|b` means either one).
import { finish, mentions, readRun } from './changed.mjs'

const answer = readRun('final.txt')

finish(
  process.argv
    .slice(2)
    .filter((term) => !mentions(answer, term))
    .map((term) => `answer lacks ${term}`),
)
