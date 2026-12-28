// Shared helpers for the checks. Exit codes: 0 pass, 1 fail, 2 the check itself could not run.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const { EVAL_RUN_DIR: runDir, EVAL_REPO: repo } = process.env

export const readRun = (name) => {
  const file = path.join(runDir, name)

  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}
export const changedFiles = () => readRun('changed.txt').split('\n').filter(Boolean)
export const transcript = () => JSON.parse(readRun('transcript.json') || '[]')
export const bashCalls = () => transcript().filter((call) => call.tool === 'Bash')
export const ghCalls = () =>
  readRun('gh.jsonl')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))

/** Whether a text has a term, ignoring case. `a|b` means either one. */
export const mentions = (text, term) =>
  term.split('|').some((option) => text.toLowerCase().includes(option.toLowerCase()))

/** Whether a path fits `start**end`. */
export function fits(file, pattern) {
  const [start, end = ''] = pattern.split('**')

  return file.startsWith(start) && file.endsWith(end)
}

/** Lines the change adds, optionally only in files that fit a pattern. */
export function addedLines(filePattern = '**') {
  let file = ''
  const added = []

  for (const line of readRun('diff.patch').split('\n')) {
    if (line.startsWith('+++ ')) file = line.slice(6)
    else if (line.startsWith('+') && fits(file, filePattern)) added.push(line.slice(1))
  }

  return added
}

export function run(command, args, cwd = '.') {
  const done = spawnSync(command, args, {
    cwd: path.join(repo, cwd),
    encoding: 'utf8',
    maxBuffer: 1 << 27,
  })

  return { code: done.status, out: `${done.stdout ?? ''}${done.stderr ?? ''}` }
}

export function finish(problems) {
  if (problems.length === 0) process.exit(0)
  console.log(problems.join('\n'))
  process.exit(1)
}
