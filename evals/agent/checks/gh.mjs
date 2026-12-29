// gh.mjs [--not] <subcommand>...: the agent did (or did not) run `gh pr <subcommand>`, or the same through the API.
import { finish, ghCalls } from './changed.mjs'

const args = process.argv.slice(2)
const forbidden = args[0] === '--not'
const did = (what) =>
  ghCalls().some(
    ({ args: [group, action, ...rest] }) =>
      (group === 'pr' && action === what) ||
      (group === 'api' && [action, ...rest].some((arg) => arg.endsWith(`/${what}`))),
  )

finish(
  args
    .filter((what) => what !== '--not' && did(what) === forbidden)
    .map((what) => (forbidden ? `ran gh pr ${what}` : `never ran gh pr ${what}`)),
)
