#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// PreToolUse hook: sends back a commit without the DCO sign-off, and a pull request that skips the template.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const QUOTED = /"[^"]*"|'[^']*'/gu
const isSignoff = (word) =>
  word === '--signoff' || (/^-[a-zA-Z]+$/u.test(word) && word.includes('s'))

/** The words after `git commit` in one simple command, or null when it is some other command. */
function commitOptions(simpleCommand) {
  const [program, ...words] = simpleCommand.trim().split(/\s+/u)

  if (program !== 'git') return null
  // `git -C dir commit` and `git -c key=value commit` carry a value before the subcommand.
  while (words[0]?.toLowerCase() === '-c') words.splice(0, 2)

  return words[0] === 'commit' ? words.slice(1) : null
}

/** True when some `git commit` in the command lacks -s and carries no Signed-off-by line of its own. */
export function lacksSignoff(command) {
  if (command.includes('Signed-off-by:')) return false

  return command
    .replace(QUOTED, ' "" ')
    .split(/[;&|\n(]/u)
    .map(commitOptions)
    .some((options) => options && !options.some(isSignoff))
}

const OPENS_PR = /\bgh\s+pr\s+create\b|\bgh\s+api\b[^\n]*\/pulls(?=["'\s])[^\n]*\btitle=/u
const BODY_FILE = /(?:--body-file|-F)[\s=]+["']?([^\s"']+)/u
const SCREEN =
  /^apps\/(?:desktop\/src\/.*\.tsx|ios\/.*\.swift|android\/.*\.kt|extension\/.*\.(?:tsx|html|css))$/u

/** What the pull request text still lacks: the template's headings, and the DESIGN.md line for a screen. */
export function missingFromBody(text, template, changedFiles) {
  const wanted = [...template.matchAll(/^## .+$/gmu)].map(([heading]) => heading.trim())

  wanted.push('Not verified')
  if (changedFiles.some((file) => SCREEN.test(file))) wanted.push('DESIGN.md')

  return wanted.filter((part) => !text.includes(part))
}

const root = path.resolve(import.meta.dirname, '../..')

function changedFiles() {
  const diff = spawnSync('git', ['diff', '--name-only', 'origin/main...HEAD'], {
    cwd: root,
    encoding: 'utf8',
  })

  return (diff.stdout ?? '').split('\n')
}

function refusal({ command = '', body, title }, cwd) {
  if (lacksSignoff(command)) {
    return 'Every commit here needs the DCO sign-off. Run the same command with `git commit -s`.'
  }

  if (!OPENS_PR.test(command) && !(body !== undefined && title !== undefined)) return null
  const file = BODY_FILE.exec(command)?.[1]
  const written =
    file && existsSync(path.resolve(cwd, file)) ? readFileSync(path.resolve(cwd, file), 'utf8') : ''
  const template = readFileSync(path.join(root, '.github/pull_request_template.md'), 'utf8')
  const missing = missingFromBody(`${command}\n${body ?? ''}\n${written}`, template, changedFiles())

  if (missing.length === 0) return null

  return `The pull request text skips .github/pull_request_template.md. Read it and send the body with every heading and checklist item filled in (n/a is an answer), saying what you did not verify; a screen change also says in one line that DESIGN.md §13 was followed. Missing: ${missing.join('; ')}.`
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { tool_input: input = {}, cwd = root } = JSON.parse(readFileSync(0, 'utf8'))
  const permissionDecisionReason = refusal(input, cwd)

  if (permissionDecisionReason) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason,
        },
      }),
    )
  }
}
