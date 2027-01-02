// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Runs one guard and says how it went.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

import { ROOT } from './tree.mjs'

export function execute({ name, cwd = '.', command, hint, needs, tells }, options = {}) {
  if (needs && !existsSync(path.join(ROOT, needs))) return Promise.resolve({ name, skipped: needs })

  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), { ...options, cwd: path.join(ROOT, cwd) })
    let output = ''

    const collect = (chunk) => {
      output += chunk
    }

    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.on('error', () => resolve({ name, skipped: command[0] }))
    child.on('close', (code, signal) =>
      resolve({ name, hint, tells, code: code ?? 1, signal, output }),
    )
  })
}

export function report({ name, hint, tells, code, output, skipped, missing, again }) {
  if (skipped) return console.log(`SKIP  ${name}: ${skipped} is not installed, so this did not run`)
  if (missing) return console.log(`WAIT  ${name}: ${missing}, so this did not run`)
  const told = tells ? `: ${output.trim().split('\n').at(-1)}` : ''

  const note = again ? ' (passed before, nothing it reads changed)' : ''

  console.log(`${code === 0 ? 'ok  ' : 'FAIL'}  ${name}${told}${note}`)

  if (code === 0) return
  const lines = output.split('\n').filter((line) => line && !/^\{"ts"|^\(pass\)|^✔/u.test(line))

  console.log(lines.slice(-40).join('\n'))
  if (hint) console.log(`hint: ${hint}`)
}
