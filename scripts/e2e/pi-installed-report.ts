// Mexerica: what pi-installed.ts says it saw, on the console and in passos.log.
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { shot } from './pi-installed-app.ts'
import { artifacts } from './processes.ts'
import { pass } from './run-pi-common.ts'

import type { Open } from './wikis-app-open.ts'

export function report(open: () => Open | undefined) {
  const done: string[] = []
  let failed = false
  const log = (line: string) => appendFileSync(join(artifacts, 'passos.log'), `${line}\n`)

  mkdirSync(artifacts, { recursive: true })

  const note = (what: string) => {
    console.log(what)
    log(what)
  }

  const passed = (what: string) => {
    done.push(what)
    pass(what)
    log(`PASS ${what}`)
  }

  const fail = async (error: unknown) => {
    failed = true
    console.error(error)
    log(`FAIL ${String(error).slice(0, 12_000)}`)
    const app = open()

    if (app) await shot(app.page, 'failure')
  }

  /** Records a failed step and goes on, so one run shows all that is missing; the exit still fails. */
  const check = async (what: string, step: () => Promise<unknown>) => {
    try {
      await step()
      passed(what)
    } catch (error) {
      await fail(error)
    }
  }

  return { note, passed, fail, check, done, failed: () => failed }
}
