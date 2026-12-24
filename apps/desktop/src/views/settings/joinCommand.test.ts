// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { generateKeyPairSync, hash, sign } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { installAndJoinCommand } from '../../../../backend/src/mexerica/join-command.ts'

import { joinCommand } from './joinCommand.ts'

/** What a machine may already have set: another server, another sign-in and other folders. */
const inherited = Object.fromEntries(
  [
    'MEXERICA_API_URL',
    'NUPHOS_API_URL',
    'ATLAS_API_URL',
    'MEXERICA_JOIN_TOKEN',
    'NUPHOS_JOIN_TOKEN',
    'MEXERICA_CLI_TOKEN',
    'NUPHOS_CLI_TOKEN',
    'NUPHOS_SESSION_TOKEN',
    'MEXERICA_AGENT_HOME',
    'NUPHOS_AGENT_HOME',
    'NUPHOS_CLI_CONFIG',
    'NUPHOS_LOCAL_RUNTIME_DIR',
    'MEXERICA_DOWNLOAD_URL',
    'NUPHOS_LATEST_URL',
    'NUPHOS_ARCHIVE',
  ].map((name) => [name, `/inherited/${name}`]),
)

/** The setting of the agent's service alone, for what the CLI does not set there itself. */
const serviceDropIn = (home: string) =>
  readFileSync(
    path.join(home, '.config/systemd/user/mexerica-agent.service.d/mexerica-join.conf'),
    'utf8',
  )
const dropIn =
  '[Service]\nUnsetEnvironment=ATLAS_API_URL MEXERICA_CLI_TOKEN NUPHOS_CLI_TOKEN NUPHOS_SESSION_TOKEN NUPHOS_CLI_CONFIG NUPHOS_LOCAL_RUNTIME_DIR\n'

/** What reaches the CLI: this join's server, code and folder under both names, and no mirror. */
const joinedWith = (home: string, api: string, token: string) =>
  ['MEXERICA', 'NUPHOS'].flatMap((prefix) => [
    `${prefix}_AGENT_HOME=${path.join(home, '.local/share/mexerica/agent')}`,
    `${prefix}_API_URL=${api}`,
    `${prefix}_DOWNLOAD_URL=`,
    `${prefix}_JOIN_TOKEN=${token}`,
  ])

test(
  'the command names the API and runs only the provisioned Mexerica CLI',
  { skip: process.platform === 'win32' },
  () => {
    const home = mkdtempSync(path.join(tmpdir(), 'join command '))

    try {
      const pathBin = path.join(home, '.local', 'bin')
      const privateBin = path.join(home, '.local', 'share', 'mexerica', 'bin')
      const official = path.join(pathBin, 'nuphos')
      const original = '#!/bin/sh\nprintf "official executed" >&2\n'
      const service = path.join(home, '.config', 'systemd', 'user', 'nuphos-agent.service')
      const config = path.join(home, '.config', 'nuphos', 'config.yaml')

      for (const file of [service, config]) {
        mkdirSync(path.dirname(file), { recursive: true })
        writeFileSync(file, 'unchanged')
      }
      mkdirSync(pathBin, { recursive: true })
      writeFileSync(official, original, { mode: 0o700 })
      writeFileSync(path.join(pathBin, 'systemctl'), '#!/bin/sh\nexit 1\n', { mode: 0o700 })
      const alias = path.join(home, 'config alias')

      symlinkSync(path.dirname(config), alias)
      const join = { token: "to'k", expiresAt: '', apiUrl: 'https://api.example.test' }
      const run = (apiUrl: string | null, folder = path.dirname(config)) =>
        spawnSync('/bin/sh', ['-c', joinCommand({ ...join, apiUrl })], {
          encoding: 'utf8',
          env: {
            ...inherited,
            HOME: home,
            PATH: `${pathBin}:/usr/bin:/bin`,
            NUPHOS_CLI_CONFIG: path.join(folder, 'config.yaml'),
            NUPHOS_AGENT_HOME: folder,
            NUPHOS_LOCAL_RUNTIME_DIR: folder,
          },
        })

      const absent = run(join.apiUrl)

      assert.equal(absent.status, 1)
      assert.equal(absent.stdout + absent.stderr, '')
      mkdirSync(privateBin, { recursive: true })
      writeFileSync(
        path.join(privateBin, 'nuphos'),
        '#!/bin/sh\ntest -z "${NUPHOS_CLI_CONFIG+x}${NUPHOS_LOCAL_RUNTIME_DIR+x}" || exit 98\nenv | grep -E "^(MEXERICA|NUPHOS|ATLAS)_" | sort >"$HOME/agent-env"\nprintf "%s|%s|%s" "$NUPHOS_API_URL" "$NUPHOS_JOIN_TOKEN" "$1"\n',
        { mode: 0o700 },
      )
      assert.equal(run(join.apiUrl).stdout, "https://api.example.test|to'k|agent")
      // Only this join's server and code reach the CLI, whatever the machine had set.
      assert.deepEqual(
        readFileSync(path.join(home, 'agent-env'), 'utf8').trim().split('\n'),
        joinedWith(home, join.apiUrl, "to'k"),
      )
      assert.equal(serviceDropIn(home), dropIn)
      assert.equal(run(null, alias).stdout, "|to'k|agent")
      assert.equal(readFileSync(official, 'utf8'), original)
      for (const file of [service, config]) assert.equal(readFileSync(file, 'utf8'), 'unchanged')
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  },
)

test('missing or unauthorized installer metadata never generates an install command', () => {
  for (const value of [
    undefined,
    '',
    'https://nuphos.example/install',
    'http://mexerica.app/install',
    'https://mexerica.app.example/install',
    'https://user@mexerica.app/install',
    'https://mexerica.app/install?other=address',
  ]) {
    assert.equal(installAndJoinCommand('unused', null, value), null)
  }
})

/** Whether this machine's OpenSSL checks ed25519, as install.sh does with the release key. */
const opensslEd25519 = /^OpenSSL (1\.1\.1|[3-9])/u.test(
  spawnSync('/bin/sh', ['-c', 'openssl version'], { encoding: 'utf8' }).stdout ?? '',
)

/**
 * A test key in place of the release key: the installer that trusts it, the key
 * the join command checks the installer with, and its signature of a file.
 */
function testReleaseKey(installer: string) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const spki = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
  const releaseSpki = /^MCowBQYDK2VwAyEA[A-Za-z0-9+/=]+$/mu

  assert.match(installer, releaseSpki)
  const trusting = installer.replace(releaseSpki, spki)

  return {
    installer: trusting,
    key: {
      pem: ['-----BEGIN PUBLIC KEY-----', spki, '-----END PUBLIC KEY-----'],
      ssh: 'ssh-ed25519 unused',
    },
    sign: (name: string, bytes: Buffer | string) => {
      const message = Buffer.concat([Buffer.from(`mexerica-release:${name}\n`), Buffer.from(bytes)])

      return `${sign(null, message, privateKey).toString('base64')}\n`
    },
  }
}

test(
  'the published installer runs only after a complete transfer and installs privately',
  { skip: process.platform !== 'linux' || !opensslEd25519 },
  () => {
    const home = mkdtempSync(path.join(tmpdir(), 'cli installer '))

    try {
      const bin = path.join(home, '.local', 'bin')
      const installed = path.join(home, '.local', 'share', 'mexerica', 'bin', 'nuphos')
      const sourcePath = new URL('../../../../cli/install.sh', import.meta.url)
      const fixtures = [
        [path.join(bin, 'nuphos'), '#!/bin/sh\necho official; exit 1\n'],
        [path.join(home, '.profile'), 'original profile'],
        [path.join(home, '.config', 'nuphos', 'cli.yaml'), 'original config'],
        [path.join(home, '.config', 'systemd', 'user', 'nuphos-agent.service'), 'original service'],
      ] as const

      for (const [file, text] of fixtures) {
        mkdirSync(path.dirname(file), { recursive: true })
        writeFileSync(file, text, { mode: 0o700 })
      }
      writeFileSync(
        path.join(home, 'nuphos'),
        '#!/bin/sh\ncase "$1" in --version) echo fixture 0.0.1;; agent) env | grep -E "^(MEXERICA|NUPHOS|ATLAS)_" | sort >"$HOME/agent-env"; printf "%s|%s|%s\\n" "$NUPHOS_JOIN_TOKEN" "$NUPHOS_API_URL" "$PATH";; esac\n',
      )
      writeFileSync(path.join(bin, 'systemctl'), '#!/bin/sh\nexit 1\n', { mode: 0o700 })
      const asset = path.join(home, 'asset')
      const tar = spawnSync('/usr/bin/tar', ['-czf', asset, '-C', home, 'nuphos'])

      assert.equal(tar.status, 0, tar.stderr.toString())
      const checksum = Buffer.from(hash('sha256', readFileSync(asset)))
      const release = testReleaseKey(readFileSync(sourcePath, 'utf8'))
      const target = `${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-unknown-linux-musl`
      const installer = `test -z "\${NUPHOS_CLI_CONFIG+x}\${NUPHOS_LOCAL_RUNTIME_DIR+x}" || exit 98\nexport NUPHOS_DOWNLOAD_URL=https://mexerica.app/assets NUPHOS_VERSION=0.0.1\n${release.installer}`

      writeFileSync(path.join(home, 'checksum'), checksum)
      writeFileSync(
        path.join(home, 'checksum.sig'),
        release.sign(`cli/v0.0.1/nuphos-${target}.tar.gz.sha256`, checksum),
      )
      writeFileSync(path.join(home, 'installer'), installer)
      writeFileSync(path.join(home, 'installer.sig'), release.sign('cli/install.sh', installer))
      writeFileSync(
        path.join(bin, 'curl'),
        [
          '#!/bin/sh',
          'while [ "$#" -gt 0 ]; do',
          '  case "$1" in',
          '    https://mexerica.app/*) url=$1;;',
          '    -o) shift; output=$1;;',
          '    -L|--location) follows=1;;',
          '  esac',
          '  shift',
          'done',
          'case "$url" in',
          '  */install) test -z "$follows" || exit 7; cp "$HOME/installer" "$output"; printf "%s" "$STATUS"; exit "$TRANSFER";;',
          '  */install.sig) cp "$HOME/installer.sig" "$output";;',
          '  */assets/*.sha256) cp "$HOME/checksum" "$output";;',
          '  */assets/*.sha256.sig) cp "$HOME/checksum.sig" "$output";;',
          '  */assets/*.tar.gz) cp "$HOME/asset" "$output";;',
          '  *) exit 8;;',
          'esac',
          '',
        ].join('\n'),
        { mode: 0o700 },
      )
      const command = installAndJoinCommand(
        "test'token",
        'https://example.test',
        'https://mexerica.app/install',
        release.key,
      )

      assert.ok(command)
      const pathEnv = `${bin}:/usr/bin:/bin`
      const run = (STATUS: string, TRANSFER: string) =>
        spawnSync('/bin/sh', ['-c', command], {
          encoding: 'utf8',
          env: {
            ...inherited,
            HOME: home,
            PATH: pathEnv,
            STATUS,
            TRANSFER,
            NUPHOS_INSTALL_DIR: bin,
            NUPHOS_CLI_CONFIG: path.join(home, '.config/nuphos/cli.yaml'),
            NUPHOS_AGENT_HOME: path.join(home, '.local/share/nuphos/agent'),
            NUPHOS_LOCAL_RUNTIME_DIR: path.join(home, '.local/share/nuphos/runtime'),
          },
        })

      const refused = run('403', '22')

      assert.notEqual(refused.status, 0)
      assert.match(refused.stderr, /refused the address of this computer \(error 403\)/)
      assert.match(refused.stderr, /Nothing was installed/)
      assert.notEqual(run('302', '0').status, 0)
      const cut = run('200', '18')

      assert.notEqual(cut.status, 0)
      assert.doesNotMatch(cut.stderr, /403/)
      assert.equal(existsSync(installed), false)
      // An installer the release key did not sign for cli/install.sh never runs.
      writeFileSync(path.join(home, 'installer.sig'), release.sign('cli/latest', installer))
      assert.notEqual(run('200', '0').status, 0)
      assert.equal(existsSync(installed), false)
      writeFileSync(path.join(home, 'installer.sig'), release.sign('cli/install.sh', installer))
      const success = run('200', '0')

      assert.equal(success.status, 0, success.stderr)
      assert.match(success.stdout, /Installed fixture/)
      assert.ok(success.stdout.includes(`test'token|https://example.test|${pathEnv}`))
      const agentEnv = readFileSync(path.join(home, 'agent-env'), 'utf8')

      assert.doesNotMatch(agentEnv, /inherited/)
      for (const line of joinedWith(home, 'https://example.test', "test'token"))
        // The fixture's installer sets its own mirror and hands on the code as install.sh does.
        if (!/^NUPHOS_DOWNLOAD_URL/.test(line)) assert.ok(agentEnv.split('\n').includes(line), line)
      assert.equal(serviceDropIn(home), dropIn)
      assert.equal(statSync(installed).mode & 0o777, 0o700)
      for (const [file, text] of fixtures) assert.equal(readFileSync(file, 'utf8'), text)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  },
)
