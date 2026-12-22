// The commands that send work out for good: into a repository's main branch, a package
// registry or a live site. A person at the conversation runs them under Full Access as any
// other command. A Task another conversation delegated asks its person first, since nobody
// typed that turn (delegated.ts).
import { asksForHelp, lastOf, MAIN_BRANCH, positional, pushedTo } from './rules'
import { unreadable } from './shell-expansions'
import { program, shortOption } from './words'

/** `advice`: what the agent is told instead of a card, when saying it another way settles it. */
export type Outward = { reason: string; advice?: string }

const MERGES: Outward = { reason: 'merges into a shared branch' }
const MAIN: Outward = { reason: 'pushes to the main branch of a remote repository' }
const RELEASES: Outward = { reason: 'publishes a version' }
const DEPLOYS: Outward = { reason: 'puts a version live' }

export const NAME_THE_BRANCH =
  'Not run: this push does not say which branch it changes. In a delegated Task, write the branch name in full (`git push origin my-branch`). A push to the main branch asks the person first.'
const UNNAMED: Outward = {
  reason: 'pushes to a branch the command does not name',
  advice: NAME_THE_BRANCH,
}

const VERSION_TAG = /^(?:refs\/)?tags\/|^v\d|^\d+\.\d/u

const dryRun = (args: string[]) =>
  args.some((word) => /^--dry-?run(?:=(?!false|none).*)?$/u.test(word))

function push(args: string[]): Outward | null {
  const pretend = lastOf(
    args,
    (word) => /^--(?:no-)?dry-run$/u.test(word) || shortOption(word, 'n'),
  )

  if (asksForHelp(args) || (pretend !== undefined && pretend !== '--no-dry-run')) return null
  const branches = pushedTo(args)

  if (branches.some((branch) => MAIN_BRANCH.test(branch))) return MAIN
  if (args.some((word) => /^--(?:all|branches|mirror)$/u.test(word))) return MAIN
  if (
    args.some((word) => /^--(?:follow-)?tags$/u.test(word)) ||
    branches.some((branch) => VERSION_TAG.test(branch))
  )
    return RELEASES

  return branches.length === 0 ||
    branches.some((branch) => /^(?:HEAD|@)?$|\*/u.test(branch) || unreadable(branch))
    ? UNNAMED
    : null
}

/** `gh api` reads unless it names another method or sends fields. */
function apiMerge(args: string[]): Outward | null {
  if (args.some((word) => /mergePullRequest|enablePullRequestAutoMerge|mergeBranch/u.test(word)))
    return MERGES
  const method = args.findIndex((word) => /^(?:-X|--method)/u.test(word))
  const named = args[method]?.replace(/^(?:-X|--method=?)/u, '') || args[method + 1]
  const writes =
    method === -1
      ? args.some((word) => /^(?:-[fF]|--(?:raw-)?field|--input)/u.test(word))
      : named?.toUpperCase() !== 'GET'

  return writes && args.some((word) => /\/(?:pulls\/[^/]+\/merge|merges)(?:$|\?)/u.test(word))
    ? MERGES
    : null
}

const hosting = (name: string, args: string[]): Outward | null => {
  const [group, verb] = subcommands(args)

  if (group === 'api') return name === 'gh' ? apiMerge(args) : null
  if (/^(?:pr|mr)$/u.test(group ?? '') && /^(?:merge|accept)$/u.test(verb ?? ''))
    return args.includes('--disable-auto') ? null : MERGES
  if (group === 'release' && verb === 'create') return RELEASES
  if (group === 'workflow' && verb === 'run') return DEPLOYS

  return null
}

/** The subcommands of each program that publish or deploy, as the words that follow it. */
const PUBLISHES: Record<string, RegExp> = {
  npm: /^publish\b/u,
  pnpm: /^publish\b/u,
  yarn: /^(?:npm |workspace \S+ (?:npm )?)?publish\b/u,
  bun: /^publish\b/u,
  lerna: /^publish\b/u,
  changeset: /^publish\b/u,
  cargo: /^publish\b/u,
  poetry: /^publish\b/u,
  uv: /^publish\b/u,
  twine: /^upload\b/u,
  gem: /^push\b/u,
  dotnet: /^nuget push\b/u,
  docker: /^(?:image |compose )?push\b/u,
  podman: /^(?:image )?push\b/u,
  helm: /^push\b/u,
}
const GOES_LIVE: Record<string, RegExp> = {
  vercel: /^(?:promote|rollback)\b/u,
  wrangler: /^(?:deploy|publish|pages (?:deploy|publish))\b/u,
  fly: /^deploy\b/u,
  flyctl: /^deploy\b/u,
  firebase: /^deploy\b/u,
  railway: /^(?:up|deploy|redeploy)\b/u,
  eas: /^(?:submit|update)\b/u,
  serverless: /^deploy\b/u,
  sls: /^deploy\b/u,
  sst: /^deploy\b/u,
  cdk: /^deploy\b/u,
  pulumi: /^up\b/u,
  terraform: /^apply\b/u,
  tofu: /^apply\b/u,
  kubectl: /^apply\b/u,
  helm: /^(?:upgrade|install)\b/u,
}
/** Programs that only go live with this flag; without it they make a preview. */
const LIVE_FLAG: Record<string, RegExp> = {
  vercel: /^--(?:prod|target=production)$/u,
  netlify: /^(?:--prod|-p)$/u,
}
const SCRIPT = /^(?:run(?:-script)? )?(?:deploy|release|publish)(?:$|[ :])/u
const PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun'])

/** Options whose value is the next word, before or among a program's subcommands. */
const TAKES_VALUE =
  /^(?:--(?:filter|prefix|dir|cwd|workspace|namespace|context|repo|profile|git-dir|work-tree)|-[CcFRn])$/u

/** A program's subcommands and what follows them, without options and their values. */
const subcommands = (args: string[]) =>
  positional(args.filter((_, index) => !TAKES_VALUE.test(args[index - 1] ?? '')))

/** The program a package runner starts (`npx vercel`, `pnpm dlx wrangler`), as its own words. */
function ran(words: string[]): string[] {
  const name = program(words[0] ?? '')
  const rest = words.slice(1)
  const runner =
    name === 'npx' || name === 'bunx'
      ? 0
      : PACKAGE_MANAGERS.has(name) && /^(?:dlx|exec|x)$/u.test(rest[0] ?? '')
        ? 1
        : -1

  if (runner === -1) return words
  const at = rest.findIndex((word, index) => index >= runner && !word.startsWith('-'))

  if (at === -1) return words
  const word = rest[at] ?? ''
  // The version in `wrangler@4` or `@scope/tool@4`; a leading `@` is the scope.
  const version = word.lastIndexOf('@')

  return [version > 0 ? word.slice(0, version) : word, ...rest.slice(at + 1)]
}

/** What the command at `at` sends out, or null. */
export function goesOut(words: string[], at: number): Outward | null {
  const [first = '', ...args] = ran(words.slice(at))
  const name = program(first)

  if (name === 'git') {
    // The first word that is not an option: `git stash push` sends nothing.
    return subcommands(args)[0] === 'push' ? push(args.slice(args.indexOf('push') + 1)) : null
  }
  if (args.some((word) => word === '--help') || dryRun(args)) return null
  if (name === 'gh' || name === 'glab') return hosting(name, args)
  const said = subcommands(args).join(' ')

  if (PUBLISHES[name]?.test(said)) return RELEASES
  if (name === 'docker' && args.includes('--push')) return RELEASES
  if (GOES_LIVE[name]?.test(said) || args.some((word) => LIVE_FLAG[name]?.test(word)))
    return DEPLOYS

  return PACKAGE_MANAGERS.has(name) && SCRIPT.test(said) ? DEPLOYS : null
}
