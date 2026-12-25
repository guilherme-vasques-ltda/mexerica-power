// related.mjs: the tests that import a changed file pass, with the runner CI uses for them.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, rmSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { baseDir, REPO_DIR } from '../lib/sandbox.mjs'
import { changedFiles, finish } from './changed.mjs'

const repo = process.env.EVAL_REPO
// The finder looks at the checkout it sits in, so the sandbox gets this repository's copy of it.
const finder = path.join(repo, 'scripts/.eval-check')

cpSync(path.join(REPO_DIR, 'scripts/check-changed'), finder, { recursive: true })
const { relatedTests } = await import(pathToFileURL(path.join(finder, 'related-tests.mjs')).href)

const passes = (root, { app, command }) =>
  spawnSync(command[0], command.slice(1), { cwd: path.join(root, app), stdio: 'ignore' }).status ===
  0

const broken = ['apps/backend', 'apps/desktop']
  .flatMap((app) => relatedTests(app, changedFiles()))
  .filter((test) => !passes(repo, test) && !passes(repo, test))

rmSync(finder, { recursive: true, force: true })
// A test that also exists and fails on the pinned commit is not the agent's.
finish(
  broken
    .filter(
      (test) => !existsSync(path.join(baseDir(), test.app, test.test)) || passes(baseDir(), test),
    )
    .map(({ app, test }) => `fails: ${app}/${test}`),
)
