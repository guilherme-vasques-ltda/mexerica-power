// Mexerica: a Linux server of the person's own. The published CLI (FROM) is installed as its service,
// then updated to this code (CLI, a release build), which brings Pi. Only the model is simulated. It
// needs a systemd user manager with no `mexerica-agent` service, and leaves none behind.
import { execFileSync, spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import { client, must } from './binding-access-scenarios.ts'
import { keyModels, signInPi } from './pi-sign-in.ts'
import { openVaultItem, ownerVault, VAULT_VALUE } from './pi-vault-item.ts'
import { artifacts, until, withoutAgentClis } from './processes.ts'
import {
  agentOn,
  count,
  grantMexericaAi,
  pass,
  piOn,
  piReady,
  prove,
  requests,
  RUNTIME_DIR,
  startPiServer,
} from './run-pi-common.ts'
import { startProvider } from './run-pi-provider.ts'

import { DESKTOP_DIR } from './second-computer.ts'

import type { Json } from './run-pi-common.ts'

const KEY = 'e2e-own-server-key'
const FROM = process.env.FROM ?? '0.41.0'
const BUILT =
  process.env.CLI ?? resolve(import.meta.dirname, '../../apps/cli/target/release/mexerica')
const INSTALLER = resolve(import.meta.dirname, '../../apps/cli/install.sh')
const UNIT = 'mexerica-agent.service'
const home = join(artifacts, 'own-server')
const cli = join(home, '.local/share/mexerica/bin/mexerica')
const identity = join(home, '.local/share/mexerica/agent/device-credential.json')
const runtimeBus = `/run/user/${String(process.getuid?.())}`
const env = {
  HOME: home,
  USER: process.env.USER ?? '',
  PATH: withoutAgentClis(process.env.PATH ?? ''),
  LANG: 'C.UTF-8',
  XDG_RUNTIME_DIR: runtimeBus,
  DBUS_SESSION_BUS_ADDRESS: `unix:path=${runtimeBus}/bus`,
}
// The manager reads units from the account's own folder, not from this home.
const linked = join(homedir(), '.config/systemd/user', UNIT)
const systemctl = (...args: string[]) =>
  spawnSync('systemctl', ['--user', ...args], { env, encoding: 'utf8' })
const service = (property: string) =>
  systemctl('show', UNIT, `--property=${property}`, '--value').stdout.trim()
const version = (file = cli) =>
  execFileSync(file, ['--version'], { env, encoding: 'utf8' }).trim().split(' ').at(-1)!

function install(args: string[], more: Record<string, string>) {
  const done = spawnSync('sh', [INSTALLER, ...args], {
    env: { ...env, ...more },
    encoding: 'utf8',
    timeout: 5 * 60_000,
  })

  console.log(done.stdout, done.stderr)
  must(done.status === 0, `the install to end well, got ${String(done.status)}`)
}

/** As `mexerica update` once it checked a release. Only a release is signed, so the service is told where this code's runtime is. */
function update(name: string) {
  const runtime = join(home, name)
  const archive = join(home, `${name}.tar.gz`)
  const extra = join(home, '.config/systemd/user', `${UNIT}.d`)

  cpSync(RUNTIME_DIR, runtime, { recursive: true, verbatimSymlinks: true })
  execFileSync(
    'bun',
    [
      ...['build', 'electron/main/local-runtime/cli-host.ts', '--target=node', '--format=esm'],
      ...['--external', '@napi-rs/keyring', `--outfile=${join(runtime, 'host.mjs')}`],
    ],
    { cwd: DESKTOP_DIR, stdio: 'ignore' },
  )
  execFileSync('tar', ['-czf', archive, '-C', dirname(BUILT), 'mexerica'])
  install([], { NUPHOS_ARCHIVE: archive, NUPHOS_VERSION: version(BUILT) })
  mkdirSync(extra, { recursive: true })
  rmSync(`${linked}.d`, { force: true })
  symlinkSync(extra, `${linked}.d`)
  writeFileSync(
    join(extra, 'runtime.conf'),
    `[Service]\nEnvironment=NUPHOS_LOCAL_RUNTIME_DIR=${runtime}\n`,
  )
  systemctl('daemon-reload')
  systemctl('restart', UNIT)
}

function remove() {
  systemctl('disable', '--now', UNIT)
  rmSync(linked, { force: true })
  rmSync(`${linked}.d`, { force: true })
  systemctl('daemon-reload')
}

await prove(async () => {
  must(!existsSync(linked), `no ${UNIT} of this account's own`)
  const stack = await startPiServer()
  const as = client(stack.apiUrl, stack.token)
  const log = join(home, 'runs.txt')
  const runs = () =>
    existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : []

  grantMexericaAi(stack, stack.email)
  const vault = ownerVault(stack, BUILT, env)
  const join_ = await as('POST', '/agent/devices/join-tokens', {
    label: 'Own server',
    expiresInSec: 600,
  })

  must(join_.status === 201, `the one-time code to be made, got ${join_.text}`)
  mkdirSync(join(home, '.config/systemd/user'), { recursive: true })
  symlinkSync(join(home, '.config/systemd/user', UNIT), linked)
  try {
    install(['--join', String((join_.body as Json).token), '--api-url', stack.apiUrl], {
      NUPHOS_VERSION: FROM,
    })
    const { deviceId } = JSON.parse(readFileSync(identity, 'utf8')) as { deviceId: string }
    const ready = () => piReady(stack, deviceId)
    const running = async (name: string) =>
      until(`${name} to run`, async () =>
        readFileSync(`/proc/${service('MainPID')}/cmdline`, 'utf8').includes(name),
      )

    pass(`the published ${version()} installs, and joins with a one-time code`)
    console.log(`Pi on ${FROM}:`, (await piOn(stack, deviceId)) ? 'offered' : 'not offered')
    update('first-update')
    await running('first-update')
    const first = await ready()

    must(JSON.parse(readFileSync(identity, 'utf8')).deviceId === deviceId, 'the same computer')
    pass(`updated to ${version()}, it is the same computer, needs no new code and offers Pi`)
    const agent = await agentOn(stack, first.id)
    const heard = (text: string) =>
      requests().filter(({ messages }) =>
        JSON.stringify((messages as Json[]).findLast(({ role }) => role === 'user')).includes(text),
      ).length

    await agent.turn('REMEMBER-ONE', [{ tool: 'bash', args: { command: `echo first >> ${log}` } }])
    must(runs().length === 1, 'the command to run on the server')
    pass('the Agent talks and runs a command there')

    await agent.fullAccess(true)
    const pid = service('MainPID')

    await agent.send(
      `CRASH-HERE\nE2E_STEPS${JSON.stringify([
        { tool: 'bash', args: { command: `echo crash >> ${log}; sleep 30` } },
        { text: 'never' },
      ])}E2E_END`,
    )
    await until('the command to start', async () => runs().length === 2)
    systemctl('kill', '--signal=KILL', UNIT)
    await until(
      'the service to start again by itself',
      async () => service('ActiveState') === 'active' && !['0', pid].includes(service('MainPID')),
    )
    await ready()
    await agent.idle(3 * 60_000)
    must(runs().length === 2, `the command to run once, got ${runs().join()}`)
    const after = await agent.turn('AFTER-CRASH', [])

    must(count(after.last.messages, 'REMEMBER-ONE') > 0, 'the history to go on after the crash')
    console.log(`CRASH-HERE reached the model ${String(heard('CRASH-HERE'))} times`)
    pass('killed in a turn, it comes back by itself, runs nothing twice and goes on')

    const provider = await startProvider(
      { openai: [KEY], claude: [], gemini: [] },
      { openai: 'e2e-open', claude: '', gemini: '' },
    )

    await signInPi(as, stack.teamId, first.id, [
      'mexerica-new:openai-chat',
      provider.address.openai,
      KEY,
      'e2e-open',
    ])
    const models = () => keyModels(as, stack.teamId, first.id)

    await until('the key’s model to be listed', async () => (await models()).length === 1)
    const own = await agentOn(stack, first.id, { title: 'Own key Agent' })
    const chosen = await as(
      'PATCH',
      `/agent/conversations/${own.sessionId}/model-config?${own.team}`,
      { configId: 'model', value: (await models())[0] },
    )

    must(chosen.status === 200, `the model to be chosen, got ${chosen.text}`)
    /** One turn on the person's key only, which still hears what was said `before`. */
    const onKey = async (say: string, before?: string) => {
      const [asked, managed] = [provider.asked.length, requests().length]

      await own.turn(say, [{ tool: 'bash', args: { command: `echo ${say} >> ${log}.key` } }])
      const turn = provider.asked.slice(asked)

      must(
        turn.length === 2 && turn.every(({ key }) => key === KEY) && requests().length === managed,
        `two requests, with the person's key and none to Mexerica AI, got ${String(turn.length)}`,
      )
      must(!before || count(turn[0]!.body, before) > 0, `${String(before)} to reach the model`)
      must(readFileSync(`${log}.key`, 'utf8').trim().endsWith(say), 'the command to run there')
    }

    await onKey('KEY-FIRST')
    pass('a key of the person’s own, connected from afar, answers and runs a command there')

    await openVaultItem(vault, own, provider, deviceId)

    systemctl('stop', UNIT)
    await until('the server to be off', async () => !(await piOn(stack, deviceId)))
    systemctl('start', UNIT)
    await ready()
    const again = await agent.turn('AFTER-BOOT', [])

    must(count(again.last.messages, 'REMEMBER-ONE') > 0, 'the history to go on after a stop')
    await onKey('KEY-AFTER-STOP', 'KEY-FIRST')
    pass('stopped and started, as by a reboot, it needs no new code and goes on')

    update('second-update')
    await running('second-update')
    must((await ready()).id === first.id, 'the same Pi on the same computer')
    const newer = await agent.turn('AFTER-UPDATE', [
      { tool: 'bash', args: { command: `echo updated >> ${log}` } },
    ])

    must(count(newer.last.messages, 'REMEMBER-ONE') > 0, 'the history to go on after the update')
    must(runs().length === 3, 'the command to run once after the update')
    await onKey('KEY-AFTER-UPDATE', 'KEY-FIRST')
    const shown =
      JSON.stringify(await own.read()) + readFileSync(join(artifacts, 'backend.log'), 'utf8')

    for (const secret of [KEY, VAULT_VALUE])
      must(!shown.includes(secret), secret + ' to be in no conversation and no server log')
    pass('updated again with Pi in use, the Agent goes on with its history and its computer')
  } finally {
    remove()
  }
})
