// Checks how registro.sh reads the registry: only an explicit 404 means absent.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const helper = join(import.meta.dirname, 'registro.sh')
const digest = `sha256:${'a'.repeat(64)}`

// A stand-in curl: the token request answers with a token, the manifest request writes
// FAKE_HEADERS to the -D file and prints FAKE_STATUS, or exits with FAKE_EXIT.
const fakeCurl = `#!/usr/bin/env bash
for arg in "$@"; do case "$arg" in *ghcr.io/token*) printf '{"token":"t"}'; exit 0 ;; esac; done
[ -z "\${FAKE_EXIT:-}" ] || exit "$FAKE_EXIT"
while [ $# -gt 0 ]; do [ "$1" = -D ] && printf '%b' "\${FAKE_HEADERS:-}" >"$2"; shift; done
printf '%s' "\${FAKE_STATUS:-}"
`

function run(env) {
  const dir = mkdtempSync(join(tmpdir(), 'registro-'))
  writeFileSync(join(dir, 'curl'), fakeCurl)
  chmodSync(join(dir, 'curl'), 0o755)
  writeFileSync(join(dir, 'auth'), 'user = "u:p"\n')
  const result = spawnSync(
    'bash',
    [
      '-c',
      'set -euo pipefail; . "$1"; manifest_digest "$2/auth" "$2" ghcr.io/owner/image 1.2.3-codex',
      '_',
      helper,
      dir,
    ],
    { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, ...env } },
  )

  return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr }
}

test('a 200 with a digest prints it', () => {
  const result = run({
    FAKE_STATUS: '200',
    FAKE_HEADERS: `HTTP/2 200\r\ndocker-content-digest: ${digest}\r\n`,
  })
  assert.equal(result.status, 0)
  assert.equal(result.stdout, digest)
})

test('an explicit 404 is the only answer that means absent', () => {
  const result = run({ FAKE_STATUS: '404', FAKE_HEADERS: 'HTTP/2 404\r\n' })
  assert.equal(result.status, 0)
  assert.equal(result.stdout, '')
})

test('a 200 without a valid digest is an error, not absent', () => {
  for (const headers of [
    'HTTP/2 200\r\n',
    'HTTP/2 200\r\ndocker-content-digest: sha256:short\r\n',
  ]) {
    const result = run({ FAKE_STATUS: '200', FAKE_HEADERS: headers })
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /200 sem digest/u)
  }
})

test('any other status, a redirect or a failed request is an error, not absent', () => {
  for (const status of ['401', '403', '429', '500', '503', '302', '']) {
    const result = run({ FAKE_STATUS: status, FAKE_HEADERS: `HTTP/2 ${status}\r\n` })
    assert.equal(result.status, 1, status)
    assert.equal(result.stdout, '')
  }
  const failed = run({ FAKE_EXIT: '7' })
  assert.equal(failed.status, 1)
  assert.match(failed.stderr, /não respondeu/u)
})
