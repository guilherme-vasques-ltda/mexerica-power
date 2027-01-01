// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Decides what a push has to pass here, and what to make of each result.
import { planSteps } from '../check-changed/plan.mjs'

const CODE = /\.(?:ts|tsx|mts|js|jsx|mjs|cjs)$/u
const GB = 1024 ** 3

/** Lint and types take 3 to 4 GB each; the rest is for whoever else is on the machine. */
export const HEAVY_FREE_BYTES = 6 * GB
/** A bigger push is a merge from upstream: too slow here, and CI covers it. */
export const MAX_FILES = 300

const NONE = /^0+$/u
const APPS = ['apps/backend', 'apps/desktop']

/** The commit to check among git's pre-push lines, or why there is none. */
export function commitToCheck(lines, head) {
  const pushed = lines
    .split('\n')
    .map((line) => line.split(' '))
    .filter(([, sha, remote]) => remote?.startsWith('refs/heads/') && !NONE.test(sha))
    .map(([, sha]) => sha)

  if (pushed.length === 0) return { skip: 'no branch in this push' }
  if (!pushed.includes(head)) return { skip: 'this push is not the commit checked out here' }

  return { commit: head }
}

export function pushSteps(files) {
  const light = planSteps(files).filter(({ name }) => name === 'format')
  const lint = planSteps(files).filter(({ name }) => name.startsWith('lint'))

  const types = APPS.filter((cwd) =>
    files.some(
      (file) => CODE.test(file) && (file.startsWith(`${cwd}/`) || file.startsWith('packages/')),
    ),
  ).map((cwd) => ({
    name: `types ${cwd}`,
    cwd,
    needs: `${cwd}/node_modules/typescript-native`,
    command: [
      'node',
      'node_modules/typescript-native/bin/tsc',
      ...(cwd === 'apps/desktop' ? ['-b'] : []),
      '--noEmit',
    ],
  }))

  return [...light, ...[...types, ...lint].map((step) => ({ ...step, heavy: true }))]
}

const MISSING_PACKAGE = /error TS2307: Cannot find module '(?!\.|@\/)/u

/** A result this machine is to blame for, or null when it is about the code. */
export function notAboutTheCode({ output = '', skipped, signal }) {
  if (skipped) return `${skipped} is not installed`
  if (signal) return 'it took too long or was stopped'
  if (MISSING_PACKAGE.test(output)) return 'a package is missing here; run the install again'
  if (output.includes('heap out of memory')) return 'it ran out of memory'

  return null
}
