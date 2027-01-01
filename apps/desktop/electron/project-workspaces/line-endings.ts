import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { sanitizedGitEnv } from '../project-memory/sources-git.ts'

const execute = promisify(execFile)
const lineEndingArgs = new Map<string, Promise<string[]>>()

/**
 * The line endings the person's own Git writes in this folder. Git for Windows installs with CRLF:
 * read without it, every line of a file their Git wrote looks changed.
 */
export function lineEndings(root: string) {
  let known = lineEndingArgs.get(root)

  if (!known) {
    const env = sanitizedGitEnv() as NodeJS.ProcessEnv

    delete env.GIT_CONFIG_GLOBAL
    delete env.GIT_CONFIG_NOSYSTEM
    known = execute('git', ['-C', root, 'config', '--get-regexp', '^core\\.(autocrlf|eol)$'], {
      env,
      shell: false,
      windowsHide: true,
      timeout: 3000,
      maxBuffer: 4096,
    }).then(
      ({ stdout }) =>
        [...stdout.matchAll(/^(core\.(?:autocrlf|eol)) (true|false|input|lf|crlf|native)\r?$/gmu)]
          // Several files may set it, and the last one wins, here as in Git.
          .flatMap(([, key, value]) => ['-c', `${key}=${value}`]),
      () => [],
    )
    lineEndingArgs.set(root, known)
  }

  return known
}
