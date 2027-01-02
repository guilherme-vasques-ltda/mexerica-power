import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const output = resolve(process.argv[process.argv.indexOf('--saida') + 1])
const work = await mkdtemp(join(tmpdir(), 'send-once-mac-'))

await mkdir(output, { recursive: true })
try {
  if (!existsSync(join(here, '../../../electron/main/mexerica/skyberga/form-buttons.ts')) ||
      !existsSync(join(here, '../../../../../packages/skyberga/src/v1.3.ts')))
    execFileSync('git', [
      'sparse-checkout', 'add', 'apps/desktop/electron/main/mexerica/skyberga', 'packages/skyberga',
    ], {
      stdio: 'inherit',
    })
  const config = join(work, 'tls.cnf')

  await writeFile(config, [
    '[req]',
    'distinguished_name=dn',
    'x509_extensions=ext',
    'prompt=no',
    '[dn]',
    'CN=Send fixture',
    '[ext]',
    'subjectAltName=DNS:localhost,IP:127.0.0.1',
    '',
  ].join('\n'))
  for (const leaf of ['first', 'next']) {
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2',
      '-config', config, '-keyout', join(work, leaf + '.key'),
      '-out', join(work, leaf + '.crt'),
    ], { stdio: 'ignore' })
  }
  execFileSync('npm', [
    'install', '--prefix', work, '--no-audit', '--no-fund', '--silent', 'electron@45.7.0', 'tldts@7.6.2',
  ], { stdio: 'inherit' })
  const electron = createRequire(join(work, 'package.json'))('electron')

  execFileSync(electron, [
    join(here, 'send-once-probe.cjs'), '--suite', work, output,
  ], { stdio: 'inherit', timeout: 360_000 })
  execFileSync(electron, [
    join(here, 'send-once-cookies.cjs'), '--cookies', work, output,
  ], { stdio: 'inherit', timeout: 30_000 })
} finally {
  await rm(work, { recursive: true, force: true })
}
