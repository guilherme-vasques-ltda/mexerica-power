// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable sonarjs/no-os-command-from-path */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { GithubGitError, localGit, localGitPaths, networkGit } from './network.ts'

const TOKEN = 'ghs_secret_token_1382'

function readConfig(output: string) {
  const config = new Map<string, string>()

  for (const line of output.split('\n')) {
    if (!line.startsWith('CFG ')) continue
    const rest = line.slice(4)
    const separator = rest.indexOf('|')

    if (separator > 0) config.set(rest.slice(0, separator), rest.slice(separator + 1))
  }

  return config
}

function readCount(output: string) {
  const line = output
    .split('\n')
    .filter((entry) => /^COUNT \d+$/.test(entry))
    .at(-1)

  return line ? Number(line.slice(6)) : NaN
}

function lastAskpass(output: string) {
  const line = output
    .split('\n')
    .filter((entry) => entry.startsWith('ASKPASS '))
    .at(-1)

  return line?.slice(8) ?? ''
}

test(
  'maps Git failures without leaking the token in argv or messages',
  { skip: process.platform === 'win32' },
  async (t) => {
    const temp = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-network-')))
    const originalPath = process.env.PATH ?? ''
    const originalProxy = { upper: process.env.HTTPS_PROXY, lower: process.env.https_proxy }
    const originalAskpass = { git: process.env.GIT_ASKPASS, ssh: process.env.SSH_ASKPASS }

    t.after(async () => {
      process.env.PATH = originalPath
      for (const [name, value] of [
        ['HTTPS_PROXY', originalProxy.upper],
        ['https_proxy', originalProxy.lower],
        ['GIT_ASKPASS', originalAskpass.git],
        ['SSH_ASKPASS', originalAskpass.ssh],
      ] as const) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
      await rm(temp, { recursive: true, force: true })
    })
    delete process.env.HTTPS_PROXY
    delete process.env.https_proxy
    process.env.GIT_ASKPASS = '/bin/false'
    process.env.SSH_ASKPASS = '/bin/false'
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
printf 'COUNT %s\\n' "$GIT_CONFIG_COUNT" >> '${log}'
printf 'CFG %s|%s\\n' "$GIT_CONFIG_KEY_0" "$GIT_CONFIG_VALUE_0" "$GIT_CONFIG_KEY_1" "$GIT_CONFIG_VALUE_1" "$GIT_CONFIG_KEY_2" "$GIT_CONFIG_VALUE_2" "$GIT_CONFIG_KEY_3" "$GIT_CONFIG_VALUE_3" "$GIT_CONFIG_KEY_4" "$GIT_CONFIG_VALUE_4" "$GIT_CONFIG_KEY_5" "$GIT_CONFIG_VALUE_5" "$GIT_CONFIG_KEY_6" "$GIT_CONFIG_VALUE_6" "$GIT_CONFIG_KEY_7" "$GIT_CONFIG_VALUE_7" >> '${log}'
printf 'ASKPASS %s|%s\\n' "\${GIT_ASKPASS+set}" "\${SSH_ASKPASS+set}" >> '${log}'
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
        'GitHub authentication failed',
      ],
      [
        '! [rejected] main -> main (non-fast-forward)\nfailed to push some refs\n',
        'rejected',
        'The branch was rejected by GitHub',
      ],
      [
        'fatal: unable to access: Could not resolve host: github.com\n',
        'network',
        'GitHub is unreachable',
      ],
      ['remote: Repository not found.\n', 'not-found', 'GitHub repository was not found'],
      ['fatal: something unexpected\n', 'unknown', 'Git command failed'],
    ] as const

    for (const [stderr, kind, message] of cases) {
      await writeFile(log, '')
      await writeFile(stderrFile, stderr)
      await assert.rejects(
        () => networkGit(repo, ['push', 'origin', 'HEAD:main'], { token: TOKEN, timeoutMs: 5000 }),
        (error: unknown) => {
          assert.ok(error instanceof GithubGitError)
          assert.equal(error.kind, kind)
          assert.equal(error.message, message)

          return true
        },
      )
      const output = await readFile(log, 'utf8')
      const config = readConfig(output)

      assert.ok(!output.includes(TOKEN))
      assert.match(output, /push/)
      assert.equal(config.get('core.askPass'), '')
      assert.equal(config.get('http.cookieFile'), '')
      assert.equal(config.get('http.proxy'), '')
      assert.equal(config.get('credential.helper'), '')
      assert.match(
        config.get('http.https://github.com/.extraheader') ?? '',
        /^AUTHORIZATION: basic /,
      )
      assert.equal(config.get('http.followRedirects'), 'false')
      assert.equal(config.get('http.sslVerify'), 'true')
      assert.equal(config.get('http.https://github.com/.sslVerify'), 'true')
      assert.equal(readCount(output), config.size)
      assert.equal(lastAskpass(output), '|')
    }

    await writeFile(log, '')
    await localGit(repo, ['--version'], {
      env: { GIT_ASKPASS: '/bin/false', SSH_ASKPASS: '/bin/false' },
    })
    assert.equal(lastAskpass(await readFile(log, 'utf8')), '|')

    process.env.HTTPS_PROXY = 'http://proxy.invalid:8080'
    await writeFile(log, '')
    await writeFile(stderrFile, cases[0][0])
    await assert.rejects(
      () => networkGit(repo, ['push', 'origin', 'HEAD:main'], { token: TOKEN, timeoutMs: 5000 }),
      (error: unknown) => error instanceof GithubGitError && error.kind === 'auth',
    )
    const proxied = readConfig(await readFile(log, 'utf8'))

    assert.equal(proxied.has('http.proxy'), false)
    assert.equal(proxied.get('core.askPass'), '')
    assert.equal(proxied.get('http.cookieFile'), '')
  },
)

test('refuses a path list that is too long to read whole, while plain output is shortened', async (t) => {
  const repo = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mep-network-')))

  t.after(() => rm(repo, { recursive: true, force: true }))
  execFileSync('git', ['init', '-b', 'main', repo], { stdio: 'ignore' })
  await writeFile(path.join(repo, 'list'), Buffer.alloc(65_000_000, 'a\0'))
  const blob = execFileSync('git', ['-C', repo, 'hash-object', '-w', 'list'], {
    encoding: 'utf8',
  }).trim()

  await assert.rejects(
    () => localGitPaths(repo, ['cat-file', 'blob', blob]),
    (error: unknown) => error instanceof GithubGitError && error.kind === 'unknown',
  )
  const shown = await localGit(repo, ['cat-file', 'blob', blob])

  assert.ok(shown.length >= 1_000_000 && shown.length < 65_000_000)
})
