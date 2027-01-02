import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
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
  noteStartedHere,
  ownFolder,
  ownFolderLaunch,
  startedHere,
  withOwnAttachments,
} from '../image/mexerica/own-folder.mjs'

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
const env = { ...bia, NUPHOS_SESSION_HOME: folder('home'), XDG_CONFIG_HOME: folder('config') }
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

test('an Agent held to its folder starts there, through the computer’s own CLI', () => {
  const skills = folder('team/skills')
  mkdirSync(join(skills, 'notes'))
  mkdirSync(join(root, 'home', '.agents', 'skills'), { recursive: true })
  symlinkSync(join(skills, 'notes'), join(root, 'home', '.agents', 'skills', 'notes'))
  const held = ownFolderLaunch(['opencode', 'acp'], env, runtime)
  const own = ownFolder(bia, runtime)

  assert.deepEqual(held.command, [
    '/opt/mexerica',
    'confine',
    ...[own, join(root, 'home'), join(root, 'config')].flatMap((path) => ['--write', path]),
    '--read',
    skills,
    '--',
    'opencode',
    'acp',
  ])
  assert.equal(held.cwd, own)
  assert.equal(held.env.NUPHOS_RUNTIME_WORKSPACE, own)
  assert.equal(held.env.TMPDIR, join(root, 'home', 'tmp'))
  assert.ok(existsSync(held.env.TMPDIR))
})

test('with no CLI to hold it, it does not start; with no limit asked for, nothing changes', () => {
  const { MEXERICA_CONFINE_CLI: _cli, ...without } = runtime
  assert.throws(() => ownFolderLaunch(['opencode'], env, without), /own folder/)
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
