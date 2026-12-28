// has.mjs <start**end> <term>...: the change adds every term in files whose path fits (`a|b` means either one).
import { addedLines, finish, mentions } from './changed.mjs'

const [filePattern, ...terms] = process.argv.slice(2)
const added = addedLines(filePattern).join('\n')

finish(
  terms.filter((term) => !mentions(added, term)).map((term) => `not in ${filePattern}: ${term}`),
)
