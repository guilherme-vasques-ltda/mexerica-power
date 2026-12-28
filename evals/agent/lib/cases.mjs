// Loads the case folders and runs their checks.
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { EVAL_DIR, sh } from './sandbox.mjs'

const CASES = path.join(EVAL_DIR, 'cases')

export function loadCases({ only, split }) {
  return readdirSync(CASES)
    .filter((id) => existsSync(path.join(CASES, id, 'case.json')))
    .map((id) => ({
      id,
      dir: path.join(CASES, id),
      prompt: readFileSync(path.join(CASES, id, 'prompt.md'), 'utf8'),
      ...JSON.parse(readFileSync(path.join(CASES, id, 'case.json'), 'utf8')),
    }))
    .filter(
      (c) => (!only || only.some((part) => c.id.includes(part))) && (!split || c.split === split),
    )
}

/** The agent's whole change, committed or not, as a patch and a file list the checks read. */
export function captureDiff({ repo, env, start, runDir }) {
  const git = (...args) => sh('git', args, { cwd: repo, env })

  git('add', '-A', '--intent-to-add')
  writeFileSync(path.join(runDir, 'diff.patch'), git('diff', start))
  writeFileSync(
    path.join(runDir, 'changed.txt'),
    git('diff', '--name-only', '--diff-filter=d', start),
  )
}

export async function runChecks({ testCase, repo, env, start, runDir }) {
  const checkEnv = {
    ...env,
    EVAL_DIR,
    EVAL_RUN_DIR: runDir,
    EVAL_START: start,
    EVAL_REPO: repo,
    EVAL_CASE_DIR: testCase.dir,
  }

  return Promise.all(testCase.checks.map((check) => runCheck(check, repo, checkEnv)))
}

export function runCheck(check, repo, env) {
  return new Promise((resolve) => {
    const child = spawn('bash', ['-c', check.run], { cwd: repo, env })
    let output = ''

    for (const pipe of [child.stdout, child.stderr]) pipe.on('data', (chunk) => (output += chunk))
    child.on('close', (code) =>
      resolve({
        id: check.id,
        weight: check.weight ?? 1,
        gate: Boolean(check.gate),
        pass: code === 0,
        broken: code === 2,
        output: output.slice(-1500),
      }),
    )
  })
}

/** The run's grade. A gate is the thing that was asked for: without it, untouched code would score well on the guards. */
export function grade(checks) {
  const total = checks.reduce((sum, check) => sum + check.weight, 0)
  const earned = checks.reduce((sum, check) => sum + (check.pass ? check.weight : 0), 0)

  return checks.some((check) => check.gate && !check.pass) ? 0 : earned / (total || 1)
}
