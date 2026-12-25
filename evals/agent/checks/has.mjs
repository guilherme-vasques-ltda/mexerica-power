// has.mjs <file regex> <text regex>...: the change adds every pattern in files matching the first argument.
import { addedLines, finish } from './changed.mjs'

const [filePattern, ...patterns] = process.argv.slice(2)
const added = addedLines(new RegExp(filePattern)).join('\n')

finish(
  patterns
    .filter((pattern) => !new RegExp(pattern, 'i').test(added))
    .map((pattern) => `not in ${filePattern}: ${pattern}`),
)
