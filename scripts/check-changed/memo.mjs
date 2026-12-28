// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Remembers which steps passed and on what, so a second check only runs what a later edit can break.
import { createHash } from 'node:crypto'

// A fixer that had nothing to fix says the same as the check.
const MODES = new Set(['--fix', '--write', '--check'])

/** One value for a step and all it reads: its command, where the branch left main, and the changed files. */
export function stepKey(step, base, hashes) {
  const command = step.command.filter((word) => !MODES.has(word))
  const read = Object.entries(hashes).filter(([file]) => !step.ignores?.test(file))

  return createHash('sha256')
    .update(JSON.stringify([command, base, read.toSorted()]))
    .digest('hex')
}

/** Wraps `run` so that a step that passed on this same key answers at once. */
export function remembering(run, state, keyOf) {
  const passed = state.read() ?? {}

  return async (step) => {
    const before = keyOf(step)

    if (passed[step.name]?.key === before) return { ...passed[step.name].result, again: true }
    const result = await run(step)

    // A fixer, or someone editing meanwhile, changed what the step read: this result is not about it.
    if (result.code === 0 && keyOf(step) === before) {
      passed[step.name] = { key: before, result: { ...result, output: result.output.slice(-400) } }
      state.write(passed)
    }

    return result
  }
}
