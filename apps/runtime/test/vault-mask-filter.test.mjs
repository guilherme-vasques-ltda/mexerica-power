import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadMasks, rememberVaultValue } from '../image/mexerica/vault-mask.mjs'
import { streamMasker } from '../image/mexerica/vault-mask-filter.mjs'

// Built at run time, so no scanner reads a key shape in this file.
const value = ['Qz8', 'Lm2Xv9', 'Rt4Kp7Wn1', 'Bs6Hj3Yd5', 'Fc0Gu'].join('')
const MASK = '[vault:BOAT_API_KEY]'
const guard = new URL('../image/runtime-guard.sh', import.meta.url).pathname
const filter = new URL('../image/mexerica/vault-mask-filter.mjs', import.meta.url).pathname
const unix = process.platform !== 'win32'

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'vault-filter-'))
  const masks = join(dir, 'masks.json')

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  rememberVaultValue(masks, 'BOAT_API_KEY', value)

  return { dir, masks }
}

const shellEnv = (masks, extra = {}) => ({
  PATH: process.env.PATH,
  BASH_ENV: guard,
  // As the Desktop sets it: a bash on a socket otherwise skips BASH_ENV (shell-guard.ts).
  SHLVL: '1',
  MEXERICA_VAULT_MASKS: masks,
  MEXERICA_VAULT_NODE: process.execPath,
  MEXERICA_VAULT_FILTER: filter,
  V: value,
  ...extra,
})

test('a value split across chunks is masked, and nothing else changes', (t) => {
  const { masks } = setup(t)
  const stream = streamMasker(loadMasks(readFileSync(masks, 'utf8')))
  const out = [
    stream.push(`a ${value.slice(0, 7)}`),
    stream.push(`${value.slice(7)} b\n`),
    stream.end(),
  ]

  assert.equal(out.join(''), `a ${MASK} b\n`)
  const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i)).toString('latin1')
  const binary = streamMasker(loadMasks(readFileSync(masks, 'utf8')))

  assert.equal(binary.push(bytes) + binary.end(), bytes)
  const none = streamMasker(null)

  assert.equal(none.push('plain') + none.end(), 'plain')
})

const shells = [
  ['bash', ['/bin/bash', '-c']],
  ...(['/bin/zsh', '/usr/bin/zsh'].some((file) => existsSync(file))
    ? [['zsh', [['/bin/zsh', '/usr/bin/zsh'].find((file) => existsSync(file)), '-c']]]
    : []),
]

for (const [name, [shell, flag]] of shells)
  test(`${name}: output comes back masked, in order, with its exit code`, { skip: !unix }, (t) => {
    const { dir, masks } = setup(t)
    // zsh reads the guard through ZDOTDIR's .zshenv, as the Desktop writes it.
    writeFileSync(join(dir, '.zshenv'), `. '${guard}'\n`)
    const run = spawnSync(
      shell,
      [
        flag,
        'printf "key %s\\n" "$V"; printf "err %s\\n" "$V" >&2; for i in 1 2 3 4 5; do echo line$i; done; exit 3',
      ],
      { env: shellEnv(masks, { ZDOTDIR: dir }), encoding: 'utf8' },
    )

    assert.equal(run.status, 3)
    assert.equal(run.stdout, `key ${MASK}\nline1\nline2\nline3\nline4\nline5\n`)
    assert.equal(run.stderr, `err ${MASK}\n`)
  })

test('binary output passes byte for byte', { skip: !unix }, (t) => {
  const { dir, masks } = setup(t)
  const bytes = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37) % 256))
  const file = join(dir, 'blob.bin')

  writeFileSync(file, bytes)
  const run = spawnSync('/bin/bash', ['-c', `cat '${file}'`], { env: shellEnv(masks) })

  assert.equal(run.status, 0)
  assert.deepEqual(run.stdout, bytes)
})

test(
  'with no Vault item open the shell runs as before, without the filter',
  { skip: !unix },
  (t) => {
    const { dir } = setup(t)
    const run = spawnSync(
      '/bin/bash',
      ['-c', 'printf "%s %s" "$V" "${MEXERICA_VAULT_MASKING:-off}"'],
      {
        env: shellEnv(join(dir, 'none.json')),
        encoding: 'utf8',
      },
    )

    assert.equal(run.stdout, `${value} off`)
  },
)

test(
  'a shell on a terminal keeps it: no filter, so programs that ask or draw still can',
  { skip: !unix || !existsSync('/usr/bin/script') },
  (t) => {
    const { masks } = setup(t)
    const command = 'test -t 1 && printf "tty %s" "${MEXERICA_VAULT_MASKING:-off}"'
    // `script` gives the shell a terminal, as the PTY some agents run commands in.
    const args =
      process.platform === 'darwin'
        ? ['-q', '/dev/null', '/bin/bash', '-c', command]
        : ['-qec', `/bin/bash -c '${command}'`, '/dev/null']
    // No terminal on stdin: macOS's script then still gives the command one.
    const run = spawnSync('/usr/bin/script', args, {
      env: shellEnv(masks),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    assert.match(run.stdout, /tty off/)
  },
)
