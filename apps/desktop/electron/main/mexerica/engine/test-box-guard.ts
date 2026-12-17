import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after } from 'node:test'
import { fileURLToPath } from 'node:url'

function compileGuard() {
  const directory = mkdtempSync(join(tmpdir(), 'box-native-'))
  const output = join(directory, 'box-confinement.node')
  const source = fileURLToPath(
    new URL('../../../../local-runtime/mexerica/engine/box-confinement.c', import.meta.url),
  )

  after(() => rmSync(directory, { recursive: true, force: true }))
  try {
    execFileSync(
      '/usr/bin/cc',
      [
        '-std=c11',
        '-O2',
        '-fPIC',
        '-shared',
        '-Wl,-z,relro,-z,now',
        `-I${join(dirname(process.execPath), '..', 'include', 'node')}`,
        '-o',
        output,
        source,
      ],
      { env: { PATH: '/usr/bin:/bin' } },
    )
  } catch (cause) {
    throw new Error(
      'Linux Box tests require a C compiler (cc) and Node.js development headers (node_api.h).',
      { cause },
    )
  }

  return output
}

export const testBoxGuard =
  process.platform === 'linux'
    ? process.env.MEXERICA_TEST_BOX_CONFINEMENT || compileGuard()
    : undefined
