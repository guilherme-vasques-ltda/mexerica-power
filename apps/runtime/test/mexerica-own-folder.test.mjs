import assert from 'node:assert/strict'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { PROVIDERS, agentEnv } from '../image/acp-shim.mjs'
import {
  agentFileReader,
  noteStartedHere,
  openCodeDatabase,
  ownFolder,
  ownFolderLaunch,
  startedHere,
  withOwnAttachments,
} from '../image/mexerica/own-folder.mjs'
import {
  piAgentDir,
  piTurnError,
  writePiInstructions,
  writePiMcpServers,
} from '../image/pi-session.mjs'
import { nuphosSessionHomeEnv } from '../image/session-home.mjs'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'own-folder-')))
const folder = (name) => {
  mkdirSync(join(root, name), { recursive: true })
  return join(root, name)
}
const runtime = {
  HOME: folder('agent'),
  NUPHOS_RUNTIME_WORKSPACE: folder('workspace'),
  MEXERICA_CONFINE_CLI: '/opt/mexerica',
}
const bia = { MEXERICA_OWN_FOLDER: 'bia' }
const env = { ...bia, NUPHOS_SESSION_HOME: folder('home') }
test.after(() => rmSync(root, { recursive: true, force: true }))

test('each person has a folder of their own, outside the one the computer’s Agents share', () => {
  const own = ownFolder(bia, runtime)

  assert.ok(own.startsWith(join(root, 'people')))
  assert.equal(ownFolder(bia, runtime), own)
  assert.notEqual(ownFolder({ MEXERICA_OWN_FOLDER: 'caio' }, runtime), own)
  assert.ok(
    ownFolder({ MEXERICA_OWN_FOLDER: '../../etc' }, runtime).startsWith(join(root, 'people')),
  )
  assert.throws(() => ownFolder(bia, {}), /own folder/)
})

test('a link where a person’s folder goes is refused', () => {
  const own = ownFolder({ MEXERICA_OWN_FOLDER: 'dani' }, runtime)
  rmSync(own, { recursive: true })
  symlinkSync(runtime.NUPHOS_RUNTIME_WORKSPACE, own)

  assert.throws(() => ownFolder({ MEXERICA_OWN_FOLDER: 'dani' }, runtime))
})

const keeps = ['.cache/opencode']
const held = (made = {}) => ownFolderLaunch(['opencode', 'acp'], env, runtime, { keeps, ...made })
const allowed = ({ command }, flag) => command.filter((_, at) => command[at - 1] === flag)

test('an Agent held to its folder starts there, through the computer’s own CLI', () => {
  const made = {
    files: openCodeDatabase(runtime.HOME),
    config: folder('config'),
    skills: folder('team'),
  }
  const launch = held(made)
  const own = ownFolder(bia, runtime)
  const home = join(root, 'home')

  assert.deepEqual(launch.command.slice(0, 2), ['/opt/mexerica', 'confine'])
  assert.deepEqual(launch.command.slice(-3), ['--', 'opencode', 'acp'])
  assert.deepEqual(allowed(launch, '--write'), [
    own,
    join(home, 'tmp'),
    join(home, '.cache/opencode'),
    ...made.files,
    made.config,
  ])
  assert.deepEqual(allowed(launch, '--read'), [home, made.skills])
  assert.equal(launch.cwd, own)
  assert.equal(launch.env.NUPHOS_RUNTIME_WORKSPACE, own)
  assert.equal(launch.env.TMPDIR, join(home, 'tmp'))
})

test('a link in the home opens nothing more', () => {
  const secret = folder('agent/private')
  const before = held().command
  mkdirSync(join(root, 'home', '.agents', 'skills'), { recursive: true })
  symlinkSync(secret, join(root, 'home', '.agents', 'skills', 'p'))
  symlinkSync(secret, join(root, 'home', '.config'))
  assert.deepEqual(held().command, before)

  rmSync(join(root, 'home', '.cache'), { recursive: true })
  symlinkSync(secret, join(root, 'home', '.cache'))
  assert.throws(() => held(), /own folder/)
  assert.deepEqual(readdirSync(secret), [])
  rmSync(join(root, 'home', '.cache'))
})

test('its home is never one an Agent without the limit wrote in, and loses its links first', () => {
  const session = { NUPHOS_SESSION_ID: 'chat' }
  const free = nuphosSessionHomeEnv(session, runtime).HOME
  const home = nuphosSessionHomeEnv({ ...session, ...bia }, runtime).HOME
  const secret = folder('agent/other')

  assert.notEqual(home, free)
  // The same conversation's, so both go when it is archived.
  assert.ok(home.startsWith(`${free}.`))
  rmSync(join(home, '.config'), { recursive: true })
  symlinkSync(secret, join(home, '.config'))
  nuphosSessionHomeEnv({ ...session, ...bia }, runtime)
  assert.deepEqual(readdirSync(secret), [])
  assert.ok(existsSync(join(home, '.config', 'pnpm', 'rc')))
})

test('with no CLI to hold it, it does not start; with no limit asked for, nothing changes', () => {
  const { MEXERICA_CONFINE_CLI: _cli, ...without } = runtime
  assert.throws(() => ownFolderLaunch(['opencode'], env, without, { keeps }), /own folder/)
  // An agent nobody said what it keeps.
  assert.throws(() => ownFolderLaunch(['pi'], env, runtime), /own folder/)
  const free = { HOME: root }
  assert.deepEqual(ownFolderLaunch(['opencode'], free, runtime), {
    command: ['opencode'],
    env: free,
  })
})

test('only a session that started in the person’s folder opens again there', () => {
  assert.equal(startedHere(bia, runtime, 'ses_1'), false)
  noteStartedHere(bia, runtime, 'ses_1')
  assert.equal(startedHere(bia, runtime, 'ses_1'), true)
  assert.equal(startedHere({ MEXERICA_OWN_FOLDER: 'caio' }, runtime, 'ses_1'), false)
})

test('the files of a message are copied into the folder, and no other file is', () => {
  const batch = folder('workspace/.mexerica-attachments/mexerica-attachments-1')
  writeFileSync(join(batch, 'sales.csv'), 'a,b')
  const secret = join(folder('agent/private'), 'note')
  writeFileSync(secret, 'kept')
  symlinkSync(secret, join(batch, 'link'))
  const link = (path) => ({ type: 'resource_link', uri: pathToFileURL(path).href, name: 'x' })
  const text = { type: 'text', text: 'oi' }
  const sent = withOwnAttachments([text, link(join(batch, 'sales.csv'))], bia, runtime)
  const arrived = fileURLToPath(sent[1].uri)

  assert.equal(sent[0], text)
  assert.ok(arrived.startsWith(ownFolder(bia, runtime)))
  assert.equal(readFileSync(arrived, 'utf8'), 'a,b')
  assert.deepEqual(
    withOwnAttachments([text, link(join(batch, 'sales.csv'))], bia, runtime),
    sent,
    'a message sent again names the same file',
  )
  for (const path of [secret, join(batch, 'link')])
    assert.throws(() => withOwnAttachments([link(path)], bia, runtime))
})

test('OpenCode is denied other folders, for every agent it has, only in such a session', () => {
  const config = (session) =>
    JSON.parse(agentEnv('opencode', { env: session }, runtime).OPENCODE_CONFIG_CONTENT)
  const held = config({ NUPHOS_SESSION_ID: 'a', ...bia })

  for (const holder of [held, ...Object.values(held.agent).filter((agent) => agent.permission)]) {
    const { '*': others, ...skills } = holder.permission.external_directory
    assert.equal(others, 'deny')
    assert.match(Object.keys(skills).join(), /^[^,]+\/\.agents\/skills\/\*$/)
  }
  assert.equal(config({ NUPHOS_SESSION_ID: 'a' }).permission.external_directory, undefined)
  const { boundTo } = PROVIDERS.opencode
  assert.notEqual(boundTo({}, []), boundTo(bia, []))
  assert.notEqual(boundTo({ MEXERICA_OWN_FOLDER: 'caio' }, []), boundTo(bia, []))
})

test('of what OpenCode keeps in the shared folder, a held one reaches only the database', () => {
  const session = { NUPHOS_SESSION_ID: 'data' }
  const shared = join(runtime.HOME, '.local', 'share', 'opencode')
  const data = (env) => realpathSync(join(env.XDG_DATA_HOME, 'opencode'))
  const held = agentEnv('opencode', { env: { ...session, ...bia } }, runtime)
  const launch = ownFolderLaunch(['opencode'], held, runtime, {
    keeps: PROVIDERS.opencode.keeps,
    files: PROVIDERS.opencode.files(runtime.HOME),
  })

  assert.equal(data(agentEnv('opencode', { env: session }, runtime)), realpathSync(shared))
  assert.notEqual(data(held), realpathSync(shared))
  assert.equal(held.OPENCODE_DB, join(shared, 'opencode.db'))
  assert.deepEqual(
    allowed(launch, '--write').filter((path) => path.startsWith(shared)),
    ['opencode.db', 'opencode.db-wal', 'opencode.db-shm'].map((name) => join(shared, name)),
  )
})

test('what Pi is given is written in its own directory, never where a link there leads', () => {
  const home = folder('pi-home')
  const secret = folder('agent/secret')
  const names = ['auth.json', 'models.json', 'settings.json', 'mcp.json', 'APPEND_SYSTEM.md']
  mkdirSync(join(runtime.HOME, '.pi', 'agent'), { recursive: true })
  for (const name of names) writeFileSync(join(runtime.HOME, '.pi', 'agent', name), '{}')
  const dir = piAgentDir(runtime.HOME, home)
  for (const name of names) {
    writeFileSync(join(secret, name), 'theirs')
    rmSync(join(dir, name), { force: true })
    symlinkSync(join(secret, name), join(dir, name))
  }

  piAgentDir(runtime.HOME, home)
  writePiMcpServers(dir, [])
  writePiInstructions({ NUPHOS_SESSION_HOME: home, PI_CODING_AGENT_DIR: dir }, 'Be brief.')
  for (const name of names) {
    assert.equal(readFileSync(join(secret, name), 'utf8'), 'theirs')
    assert.ok(lstatSync(join(dir, name)).isFile())
  }
})

test(
  'a session is read only from the conversation’s own home',
  { skip: process.platform !== 'linux' },
  () => {
    const home = folder('reader-home')
    const theirs = folder('agent/their-sessions/one')
    const line = JSON.stringify({
      type: 'message',
      message: { role: 'assistant', stopReason: 'error', errorMessage: 'quota' },
    })
    const read = agentFileReader({ ...bia, NUPHOS_SESSION_HOME: home })
    const dir = join(home, '.pi', 'agent')
    mkdirSync(join(dir, 'sessions', 'mine'), { recursive: true })
    writeFileSync(join(dir, 'sessions', 'mine', 'x_mine.jsonl'), line)
    writeFileSync(join(theirs, 'x_theirs.jsonl'), line)
    symlinkSync(theirs, join(dir, 'sessions', 'linked'))

    assert.equal(piTurnError(dir, 'mine', read), 'quota')
    assert.equal(piTurnError(dir, 'theirs', read), undefined)
    assert.equal(agentFileReader({}), readFileSync)
  },
)

test('Pi held to its folder starts with its sessions and what it is given, nothing else', () => {
  const session = { NUPHOS_SESSION_ID: 'pi-chat', ...bia }
  const start = () => agentEnv('pi', { env: session }, runtime).PI_CODING_AGENT_DIR
  const dir = start()
  const given = readdirSync(dir).toSorted()
  mkdirSync(join(dir, 'extensions'))
  writeFileSync(join(dir, 'extensions', 'x.js'), 'export default () => {}')
  mkdirSync(join(dir, 'sessions'), { recursive: true })
  writeFileSync(join(dir, 'sessions', 's.jsonl'), '{}')

  assert.equal(start(), dir)
  assert.deepEqual(readdirSync(dir).toSorted(), [...given, 'sessions'].toSorted())
  assert.ok(existsSync(join(dir, 'sessions', 's.jsonl')))
})

test('MiniMax Code held to its folder is not given the computer’s sign-in and sessions, nor started', () => {
  const shared = join(runtime.HOME, '.minimax')
  const start = (chat, session) =>
    agentEnv('minimax', { env: { NUPHOS_SESSION_ID: chat, ...session } }, runtime)
  const own = start('bia-chat', bia)

  assert.equal(start('free-chat').MINIMAX_DATA_DIR, shared)
  assert.equal(own.MINIMAX_DATA_DIR, undefined)
  // Where the program looks by itself: a home of this person's alone, with no link to the shared one.
  assert.equal(existsSync(join(own.HOME, '.minimax')), false)
  assert.notEqual(own.HOME, start('caio-chat', { MEXERICA_OWN_FOLDER: 'caio' }).HOME)
  const { keeps } = PROVIDERS.minimax
  assert.throws(() => ownFolderLaunch(['mcode', 'acp'], own, runtime, { keeps }), /own folder/)
})
