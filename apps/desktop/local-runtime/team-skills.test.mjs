import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { nuphosSessionHomeEnv } from '../../runtime/image/session-home.mjs'
import { nuphosShowTeamSkills } from '../../runtime/image/team-skills.mjs'
import { teamSkillsCases } from '../../runtime/test/team-skills-cases.mjs'
import { patchDesktopShim } from './adapter-patches.mjs'
import { nuphosLocalSyncSkills } from './skills-sync.mjs'

// The adapter has it beside the sync, which calls it by name.
globalThis.nuphosSessionHomeEnv = nuphosSessionHomeEnv
teamSkillsCases(nuphosLocalSyncSkills, nuphosShowTeamSkills)

// Answers with the skills in its home when it started and now, and the prompt it was given.
const AGENT = `
const list = () => {
  try { return require('node:fs').readdirSync(process.env.HOME + '/.agents/skills').sort() } catch { return [] }
}
const atStart = list()
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) return
  const seen = { atStart, now: list(), text: params?.prompt?.map((part) => part.text).join() }
  const result = method === 'session/new' ? { sessionId: 's', seen } : { seen }
  console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
})
`

test("the staged shim gives an agent its team's skills before it starts, tells it, and keeps them current", async (t) => {
  // The shim only starts when run by its real path, and macOS has its temporary directory behind a link.
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'shim-skills-')))
  const image = fileURLToPath(new URL('../../runtime/image', import.meta.url))
  const skill = (name) => ({ path: `${name}/SKILL.md`, contentBase64: 'IyBT' })
  let files = [skill('aws'), skill('deploy')]
  const server = createServer((_, response) =>
    response.end(JSON.stringify({ revision: `r${String(files.length)}`, files })),
  )

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  cpSync(image, join(root, 'image'), {
    recursive: true,
    filter: (source) => !source.includes('node_modules'),
  })
  writeFileSync(
    join(root, 'image/acp-shim.mjs'),
    patchDesktopShim(readFileSync(join(image, 'acp-shim.mjs'), 'utf8')),
  )
  writeFileSync(join(root, 'agent.cjs'), AGENT)
  const child = spawn(process.execPath, [join(root, 'image/acp-shim.mjs'), 'custom'], {
    env: {
      PATH: process.env.PATH,
      HOME: root,
      NUPHOS_RUNTIME_WORKSPACE: join(root, 'workspace'),
      NUPHOS_AGENT_EXECUTABLE: process.execPath,
      NUPHOS_AGENT_ARGS: JSON.stringify([join(root, 'agent.cjs')]),
    },
    stdio: ['pipe', 'pipe', 'inherit'],
  })

  t.after(async () => {
    child.kill()
    await once(child, 'exit')
    server.close()
    rmSync(root, { recursive: true, force: true })
  })
  const replies = new Map()

  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line)

    replies.get(message.id)?.(message)
  })
  let id = 0
  const call = async (method, params) => {
    const reply = new Promise((resolve) => replies.set(++id, resolve))

    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    const { result, error } = await reply

    assert.equal(error, undefined)

    return result.seen
  }
  const env = {
    NUPHOS_SESSION_ID: 'conversation',
    NUPHOS_RUNTIME_SKILLS_URL: `http://127.0.0.1:${String(server.address().port)}/t`,
    NUPHOS_RUNTIME_SKILLS_TOKEN: 'token',
  }
  const prompt = () =>
    call('session/prompt', { sessionId: 's', prompt: [{ type: 'text', text: 'hi' }] })

  await call('initialize', { protocolVersion: 1, clientCapabilities: {} })
  const opened = await call('session/new', {
    cwd: root,
    mcpServers: [],
    _meta: { 'ai.nuphos/session': { systemPrompt: 'Be brief.', env } },
  })

  assert.deepEqual(opened.atStart, ['deploy'])
  assert.match((await prompt()).text, /Be brief\.[\s\S]*`~\/\.agents\/skills`[^\n]*: deploy\./u)
  files = [...files, skill('report')]
  // The sync runs beside the prompt, not before it.
  for (let tries = 0; (await prompt()).now.length < 2; tries += 1) {
    assert.ok(tries < 100, 'the new skill never arrived')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
})
