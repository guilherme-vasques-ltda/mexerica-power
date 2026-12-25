// final.mjs <regex>...: the last answer matches every pattern.
import { finish, readRun } from './changed.mjs'

const answer = readRun('final.txt')

finish(
  process.argv
    .slice(2)
    .filter((pattern) => !new RegExp(pattern, 'i').test(answer))
    .map((pattern) => `answer lacks ${pattern}`),
)
