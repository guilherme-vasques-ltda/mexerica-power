// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { generateKeyPairSync, sign } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  sshBinary,
  sshConfigHosts,
  sshJoinDevice,
  sshJoinArgs,
  sshJoinProblem,
  sshJoinScript,
} from './ssh-join-core.ts'

const home = '/home/me'

function hostsFrom(files: Record<string, string>) {
  return sshConfigHosts(join(home, '.ssh/config'), {
    home,
    read: (path) => files[path] ?? null,
    list: (dir) =>
      Object.keys(files)
        .filter((path) => path.startsWith(`${dir}/`))
        .map((path) => path.slice(dir.length + 1)),
  })
}

test('lists concrete Host aliases with their first HostName and User, following Include', () => {
  const hosts = hostsFrom({
    '/home/me/.ssh/config': [
      '# work',
      'Include config.d/*',
      'Host build build-alt',
      '  HostName build.lan',
      '  User ubuntu',
      '  HostName ignored',
      'Host *.internal !bastion',
      '  User nobody',
      'Match host db',
      '  User postgres',
      'Host = "studio"',
      '  user = me',
    ].join('\n'),
    '/home/me/.ssh/config.d/b': 'Host gpu\n  HostName gpu.lan',
    '/home/me/.ssh/config.d/a': 'Host pi\r\n  User pi\r\n',
  })

  assert.deepEqual(hosts, [
    { alias: 'pi', user: 'pi' },
    { alias: 'gpu', hostName: 'gpu.lan' },
    { alias: 'build', hostName: 'build.lan', user: 'ubuntu' },
    { alias: 'build-alt', hostName: 'build.lan', user: 'ubuntu' },
    { alias: 'studio', user: 'me' },
  ])
})

test('a missing config or an Include loop lists what it can', () => {
  assert.deepEqual(hostsFrom({}), [])
  assert.deepEqual(hostsFrom({ '/home/me/.ssh/config': 'Include ~/.ssh/config\nHost a' }), [
    { alias: 'a' },
  ])
})

test('ssh runs without prompts, with a port when given, and never reads the target as an option', () => {
  assert.deepEqual(sshJoinArgs(' me@box.lan:2222 '), [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=15',
    '-p',
    '2222',
    '--',
    'me@box.lan',
    'sh -s',
  ])
  assert.equal(sshJoinArgs('build')?.at(-2), 'build')
  assert.equal(sshJoinArgs('-oProxyCommand=x'), null)
  assert.equal(sshJoinArgs('a b'), null)
})

test('the script starts the agent in the background with the token from stdin', () => {
  const script = sshJoinScript({ token: 'nj_1', apiUrl: 'https://api.dev' })

  assert.doesNotMatch(script, /curl|\.local\/bin\/nuphos|\.local\/share\/nuphos/)
  assert.match(script, /root="\$HOME\/\.local\/share\/mexerica"/)
  assert.match(script, /cli="\$root\/bin\/nuphos"/)
  assert.match(script, /test -x "\$cli"/)
  assert.match(
    script,
    /MEXERICA_API_URL='https:\/\/api.dev' NUPHOS_API_URL='https:\/\/api.dev' MEXERICA_JOIN_TOKEN='nj_1' NUPHOS_JOIN_TOKEN='nj_1' nohup "\$cli" agent .*&\n/,
  )
  assert.match(
    sshJoinScript({ token: 'nj_1', apiUrl: 'https://api.mexerica.app' }),
    /NUPHOS_API_URL='https:\/\/api.mexerica.app' /,
  )
  assert.doesNotMatch(sshJoinScript({ token: 'nj_1', apiUrl: null }), /API_URL=/)
  // An agent that exits without joining fails the run with its log, instead of a silent wait;
  // one that installed the systemd service exits once it joined.
  assert.match(
    script,
    /\[ -s "\$cred" \] \|\| kill -0 \$agent 2>\/dev\/null \|\| \{ cat "\$HOME\/.mexerica-agent.log" >&2; exit 1; \}/,
  )
  // It names the computer it joined, so Desktop waits for that one.
  assert.match(script, /device-credential\.json[\s\S]*"deviceId"[\s\S]*Device: /)
  // A credential still missing after the wait leaves the id out instead of failing the run.
  assert.match(script, /Device: [^\n]*"\$cred" 2>\/dev\/null \|\| true\n/)
  assert.throws(() => sshJoinScript({ token: "x'; rm -rf ~", apiUrl: null }))
})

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

/** Whether this machine's OpenSSL checks ed25519, as the installer check does with the release key. */
const openssl3 = /^OpenSSL [3-9]/u.test(
  spawnSync('/bin/sh', ['-c', 'openssl version'], { encoding: 'utf8' }).stdout ?? '',
)

test(
  'SSH installs only a signed installer, which never gets the token, then joins',
  { skip: process.platform !== 'linux' || !openssl3 },
  () => {
    const home = mkdtempSync(join(tmpdir(), 'ssh install '))

    try {
      const { privateKey, publicKey } = generateKeyPairSync('ed25519')
      const spki = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
      const key = {
        pem: ['-----BEGIN PUBLIC KEY-----', spki, '-----END PUBLIC KEY-----'],
        ssh: 'ssh-ed25519 unused',
      }
      const url = 'https://download.mexerica.app/cli/install.sh'
      const installer = [
        'printf "%s" "${NUPHOS_JOIN_TOKEN:-none}" >"$HOME/installer-saw"',
        'env >"$HOME/installer-env"',
        'mkdir -p "$NUPHOS_INSTALL_DIR"',
        'cat >"$NUPHOS_INSTALL_DIR/nuphos" <<"CLI"',
        '#!/bin/sh',
        'mkdir -p "$NUPHOS_AGENT_HOME"',
        'printf "%s" "$NUPHOS_JOIN_TOKEN" >"$HOME/agent-saw"',
        'env | grep -E "^(MEXERICA|NUPHOS|ATLAS)_" | sort >"$HOME/agent-env"',
        'echo \'{"deviceId": "device-1"}\' >"$NUPHOS_AGENT_HOME/device-credential.json"',
        'CLI',
        'chmod 700 "$NUPHOS_INSTALL_DIR/nuphos"',
        '',
      ].join('\n')
      const signature = (name: string) =>
        sign(null, Buffer.from(`mexerica-release:${name}\n${installer}`), privateKey).toString(
          'base64',
        )
      const bin = join(home, 'bin')

      mkdirSync(bin)
      writeFileSync(join(bin, 'systemctl'), '#!/bin/sh\nexit 1\n', { mode: 0o700 })
      // The script's waits for the agent, in tenths of their seconds.
      writeFileSync(join(bin, 'sleep'), '#!/bin/sh\nexec /bin/sleep "0.$1"\n', { mode: 0o700 })
      writeFileSync(join(home, 'installer'), installer)
      writeFileSync(
        join(bin, 'curl'),
        [
          '#!/bin/sh',
          'while [ "$#" -gt 0 ]; do',
          '  case "$1" in https://*) url=$1;; -o) shift; output=$1;; esac',
          '  shift',
          'done',
          'case "$url" in',
          `  ${url}) cp "$HOME/installer" "$output"; printf 200;;`,
          `  ${url}.sig) cp "$HOME/signature" "$output";;`,
          '  *) exit 8;;',
          'esac',
          '',
        ].join('\n'),
        { mode: 0o700 },
      )
      const script = sshJoinScript(
        { token: 'fixture', apiUrl: 'https://api.example.test', cliInstallUrl: url },
        key,
      )
      const child = () =>
        spawnSync('/bin/sh', ['-s'], {
          input: script,
          encoding: 'utf8',
          env: { ...inherited, HOME: home, PATH: `${bin}:/usr/bin:/bin` },
        })

      writeFileSync(join(home, 'signature'), signature('cli/latest'))
      const refused = child()

      assert.notEqual(refused.status, 0)
      assert.match(refused.stderr, /The Mexerica CLI could not be installed/)
      assert.equal(existsSync(join(home, 'installer-saw')), false)
      assert.equal(existsSync(join(home, 'agent-saw')), false)

      writeFileSync(join(home, 'signature'), signature('cli/install.sh'))
      const joined = child()

      assert.equal(joined.status, 0, joined.stderr)
      assert.equal(readFileSync(join(home, 'installer-saw'), 'utf8'), 'none')
      assert.equal(readFileSync(join(home, 'agent-saw'), 'utf8'), 'fixture')
      // Nothing the machine had set reaches either of them: only this join's server and folder do.
      assert.doesNotMatch(readFileSync(join(home, 'installer-env'), 'utf8'), /\/inherited\//)
      assert.deepEqual(readFileSync(join(home, 'agent-env'), 'utf8').trim().split('\n'), [
        'MEXERICA_AGENT_HOME=' + join(home, '.local/share/mexerica/agent'),
        'MEXERICA_API_URL=https://api.example.test',
        'MEXERICA_DOWNLOAD_URL=',
        'MEXERICA_JOIN_TOKEN=fixture',
        'NUPHOS_AGENT_HOME=' + join(home, '.local/share/mexerica/agent'),
        'NUPHOS_API_URL=https://api.example.test',
        'NUPHOS_DOWNLOAD_URL=',
        'NUPHOS_JOIN_TOKEN=fixture',
      ])
      // The service alone drops what the CLI does not set for it.
      assert.equal(
        readFileSync(
          join(home, '.config/systemd/user/mexerica-agent.service.d/mexerica-join.conf'),
          'utf8',
        ),
        '[Service]\nUnsetEnvironment=ATLAS_API_URL MEXERICA_CLI_TOKEN NUPHOS_CLI_TOKEN NUPHOS_SESSION_TOKEN NUPHOS_CLI_CONFIG NUPHOS_LOCAL_RUNTIME_DIR\n',
      )
      assert.equal(sshJoinDevice(joined.stdout), 'device-1')
      assert.equal((joined.stdout + joined.stderr).includes('fixture'), false)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  },
)

test('without the published installer SSH downloads nothing', () => {
  for (const cliInstallUrl of [undefined, 'https://installer.example/install.sh'])
    assert.doesNotMatch(sshJoinScript({ token: 'nj_1', apiUrl: null, cliInstallUrl }), /curl/)
})

test(
  'SSH refuses a missing or linked private CLI before starting anything',
  { skip: process.platform === 'win32' },
  () => {
    const home = mkdtempSync(join(tmpdir(), 'ssh join '))

    try {
      const pathBin = join(home, '.local', 'bin')
      const privateRoot = join(home, '.local', 'share', 'mexerica')
      const privateBin = join(privateRoot, 'bin')
      const upstream = join(pathBin, 'nuphos')
      const script = sshJoinScript({ token: 'fixture', apiUrl: null })
      const child = () =>
        spawnSync('/bin/sh', ['-s'], {
          input: script,
          encoding: 'utf8',
          env: { HOME: home, PATH: `${pathBin}:/usr/bin:/bin` },
        })

      mkdirSync(pathBin, { recursive: true })
      writeFileSync(upstream, '#!/bin/sh\ntouch "$HOME/unexpected"\n', { mode: 0o700 })
      const absent = child()

      assert.equal(absent.status, 1)
      assert.match(absent.stderr, /Provision the Mexerica CLI/)
      mkdirSync(privateBin, { recursive: true })
      symlinkSync(upstream, join(privateBin, 'nuphos'))
      assert.equal(child().status, 1)
      rmSync(privateBin, { recursive: true })
      symlinkSync(pathBin, privateBin, 'dir')
      assert.equal(child().status, 1)
      rmSync(privateBin)
      mkdirSync(privateBin)
      writeFileSync(join(privateBin, 'nuphos'), '#!/bin/sh\n: > "$HOME/unexpected"\n', {
        mode: 0o700,
      })
      const upstreamHome = join(home, '.local', 'share', 'nuphos', 'agent')

      mkdirSync(upstreamHome, { recursive: true })
      writeFileSync(join(upstreamHome, 'device-credential.json'), '{"deviceId":"official-fixture"}')
      symlinkSync(upstreamHome, join(privateRoot, 'agent'), 'dir')
      const linked = child()

      assert.equal(linked.status, 1)
      assert.match(linked.stderr, /Refusing to use linked Mexerica agent data or log paths/u)
      assert.equal(linked.stdout, '')
      rmSync(join(privateRoot, 'agent'))
      symlinkSync(join(upstreamHome, 'device-credential.json'), join(home, '.mexerica-agent.log'))
      assert.equal(child().status, 1)
      rmSync(join(home, '.mexerica-agent.log'))
      assert.equal(existsSync(join(home, 'unexpected')), false)
      assert.equal(existsSync(join(home, '.mexerica-agent.log')), false)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  },
)

test('failures are told apart by what ssh wrote', () => {
  assert.equal(sshJoinProblem(255, 'Host key verification failed.\r\n'), 'host-key')
  assert.equal(sshJoinProblem(255, 'me@box: Permission denied (publickey).'), 'auth')
  assert.equal(sshJoinProblem(255, 'ssh: Could not resolve hostname box'), 'unreachable')
  assert.equal(sshJoinProblem(1, 'The Nuphos CLI did not install.'), 'failed')
  assert.equal(sshJoinProblem(1, 'curl: (22) The requested URL returned error: 403\n'), 'blocked')
  assert.equal(sshJoinProblem(1, 'Error: Could not join Mexerica (HTTP 403).'), 'blocked')
  assert.equal(sshJoinProblem(1, 'curl: (22) The requested URL returned error: 404'), 'failed')
  assert.equal(sshJoinProblem(1, 'mkdir: /opt/x: Permission denied'), 'failed')
})

test('the system ssh, wherever OpenSSH puts it', () => {
  assert.equal(sshBinary('darwin'), '/usr/bin/ssh')
  assert.equal(sshBinary('win32', 'D:\\Win'), 'D:\\Win\\System32\\OpenSSH\\ssh.exe')
})

test('the joined computer is the id the script printed', () => {
  assert.equal(
    sshJoinDevice('Installed nuphos\nStarted.\nDevice: b6b2bd58-fd01-4414\n'),
    'b6b2bd58-fd01-4414',
  )
  assert.equal(sshJoinDevice('Started.\n'), null)
})
