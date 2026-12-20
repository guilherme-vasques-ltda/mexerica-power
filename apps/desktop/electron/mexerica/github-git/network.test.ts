// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable sonarjs/no-os-command-from-path */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { GithubGitError, networkGit } from './network.ts'

const TOKEN = 'ghs_secret_token_1382'

test(
  'maps Git failures without leaking the token in argv or messages',
  { skip: process.platform === 'win32' },
  async (t) => {
    const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-network-')))
    const originalPath = process.env.PATH ?? ''

    t.after(async () => {
      process.env.PATH = originalPath
      await rm(temp, { recursive: true, force: true })
    })
    const repo = path.join(temp, 'repo')
    const bin = path.join(temp, 'bin')
    const log = path.join(temp, 'argv.log')
    const stderrFile = path.join(temp, 'stderr.txt')

    await mkdir(repo)
    await mkdir(bin)
    execFileSync('git', ['init', '-b', 'main', repo], { stdio: 'ignore' })
    await writeFile(path.join(repo, 'readme.txt'), 'base\n')
    execFileSync('git', ['-C', repo, 'add', '.'], { stdio: 'ignore' })
    execFileSync(
      'git',
      [
        '-C',
        repo,
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.invalid',
        'commit',
        '-m',
        'base',
      ],
      { stdio: 'ignore' },
    )
    const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
    const wrapper = path.join(bin, 'git')

    await writeFile(
      wrapper,
      `#!/bin/sh
printf '%s\\n' "$@" >> '${log}'
printf 'CFG %s|%s|%s|%s|%s|%s\\n' "$GIT_CONFIG_COUNT" "$GIT_CONFIG_KEY_0" "$GIT_CONFIG_KEY_1" "$GIT_CONFIG_KEY_2" "$GIT_CONFIG_KEY_3" "$GIT_CONFIG_KEY_4" >> '${log}'
printf 'CFGVALUES %s|%s|%s\\n' "$GIT_CONFIG_VALUE_2" "$GIT_CONFIG_VALUE_3" "$GIT_CONFIG_VALUE_4" >> '${log}'
case " $* " in
  *" push "*) cat '${stderrFile}' >&2; exit 1;;
esac
exec '${realGit}' "$@"
`,
    )
    await chmod(wrapper, 0o755)
    process.env.PATH = `${bin}:${originalPath}`

    const cases = [
      [
        `fatal: Authentication failed for https://x-access-token:${TOKEN}@github.com/acme/app.git\n`,
        'auth',
      ],
      ['! [rejected] main -> main (non-fast-forward)\nfailed to push some refs\n', 'rejected'],
      ['fatal: unable to access: Could not resolve host: github.com\n', 'network'],
      ['remote: Repository not found.\n', 'not-found'],
      ['fatal: something unexpected\n', 'unknown'],
    ] as const

    for (const [stderr, kind] of cases) {
      await writeFile(log, '')
      await writeFile(stderrFile, stderr)
      await assert.rejects(
        () => networkGit(repo, ['push', 'origin', 'HEAD:main'], { token: TOKEN, timeoutMs: 5000 }),
        (error: unknown) => {
          assert.ok(error instanceof GithubGitError)
          assert.equal(error.kind, kind)
          assert.ok(!error.message.includes(TOKEN))
          assert.ok(!error.message.includes('fatal'))
          assert.ok(!error.message.includes('x-access-token'))
          assert.ok(!error.message.includes('non-fast-forward'))
          assert.ok(!error.message.includes('github.com'))

          return true
        },
      )
      const argv = await readFile(log, 'utf8')

      assert.ok(!argv.includes(TOKEN))
      assert.match(argv, /push/)
      assert.match(
        argv,
        /CFG 5\|credential\.helper\|http\.https:\/\/github\.com\/\.extraheader\|http\.followRedirects\|http\.sslVerify\|http\.https:\/\/github\.com\/\.sslVerify/,
      )
      assert.match(argv, /CFGVALUES false\|true\|true/)
    }
  },
)
