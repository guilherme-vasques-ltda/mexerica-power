// Mexerica: `node --experimental-strip-types scripts/e2e/run-pi-context.ts`. What the model is sent on
// Pi: instructions, AGENTS.md, memory, history, skills and a file, on the first message, after an
// automatic summary and after the computer starts again, each exactly once.
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { must } from './binding-access-scenarios.ts'
import { until } from './processes.ts'
import {
  agentOn,
  attach,
  count,
  grantMexericaAi,
  pass,
  piOn,
  piReady,
  PNG,
  prove,
  requests,
  startPi,
} from './run-pi-common.ts'

import type { Json } from './run-pi-common.ts'

const RULES = ['AGENT-RULE-ONE', 'TEAM-RULE-ONE', 'FOLDER-RULE-ONE']
/** Over what Pi keeps of a conversation whole, so there is something to summarize. */
const LONG = 'tangerine '.repeat(9000)

/** Each text is in what the model was sent this many times. */
function sent(when: string, messages: Json[], times: Record<string, number>) {
  for (const [text, expected] of Object.entries(times)) {
    const found = count(messages, text)

    must(
      found === expected,
      `${text} ${String(expected)} time(s) ${when}, got ${String(found)}: ${JSON.stringify(
        messages.map((m) => [m.role, count(m, text)]),
      )}`,
    )
  }
}

const once = Object.fromEntries(RULES.map((rule) => [rule, 1]))

await prove(async () => {
  const { stack, computer, as } = await startPi()

  grantMexericaAi(stack, stack.email)
  const runtime = await piReady(stack, computer.deviceId)
  const userId = String(runtime.local.ownerUserId)
  const workspace = join(computer.home, '.nuphos-agent', 'users', userId, 'workspace')

  mkdirSync(workspace, { recursive: true })
  writeFileSync(join(workspace, 'AGENTS.md'), 'Folder rule: FOLDER-RULE-ONE\n')
  const rule = await as('POST', `/teams/${stack.teamId}/instructions`, {
    scope: 'team',
    title: 'Team rule',
    content: 'TEAM-RULE-ONE',
  })

  must(rule.status === 201, `the team’s rule to be saved, got ${rule.text}`)
  for (const [scope, name] of [
    ['team', 'e2e-team-skill'],
    ['personal', 'e2e-own-skill'],
  ]) {
    const form = new FormData()
    const text = `---\nname: ${name}\ndescription: ${name} for the test\n---\n\nBODY-OF-${name}\n`

    form.set('key', `skills/${name}/SKILL.md`)
    form.set('file', new File([text], 'SKILL.md', { type: 'text/markdown' }))
    const saved = await fetch(
      `${stack.apiUrl}/teams/${stack.teamId}/skills/object?scope=${scope}`,
      { method: 'POST', headers: { authorization: `Bearer ${stack.token}` }, body: form },
    )

    must(saved.status === 201, `the ${scope} skill to be saved, got ${await saved.text()}`)
  }
  const writer = await agentOn(stack, runtime.id, { title: 'Writer' })

  const saved = await writer.turn('Save', [
    {
      tool: 'mcp__nuphos_tools__save_memory',
      args: {
        label: 'Save',
        scope: 'personal',
        title: 'Report color',
        text: 'The quarterly report color is OWN-MEMORY-ONE',
        keywords: ['report', 'color'],
      },
    },
  ])
  // Only a memory the person marked goes along by itself.
  const memoryId = /memoryId[^0-9a-f]+([0-9a-f]{24})/u.exec(
    JSON.stringify(saved.last.messages.at(-1)),
  )?.[1]
  const marked = await as(
    'PUT',
    `/agent/memories/${String(memoryId)}/recall?scope=personal&${writer.team}`,
    { mode: 'relevant' },
  )

  must(marked.status === 200, `the memory to be marked, got ${marked.text}`)
  const agent = await agentOn(stack, runtime.id)
  const instructed = await as('PATCH', `/agent/conversations/${agent.sessionId}/instructions`, {
    teamId: stack.teamId,
    instructions: 'AGENT-RULE-ONE',
  })

  must(instructed.status === 200, `the Agent’s rules to be saved, got ${instructed.text}`)

  const first = await agent.turn('FIRST-MESSAGE What is the quarterly report color?', [])

  sent('on the first message', first.last.messages, {
    ...once,
    'FIRST-MESSAGE': 1,
  })
  const second = await agent.turn('SECOND-MESSAGE', [])

  sent('on the second', second.last.messages, {
    ...once,
    'FIRST-MESSAGE': 1,
    'SECOND-MESSAGE': 1,
  })
  pass('the rules of the Agent, the team and the folder, and the history, are sent once')

  // By design a marked memory goes along in the person's private Tasks, never in an Agent's chat.
  const task = await agentOn(stack, runtime.id, { id: randomUUID() })
  const more = { runtimeId: runtime.id, agentRuntime: 'pi' }
  const asked = await task.turn('What is the quarterly report color?', [], { more })

  sent('in a Task', asked.last.messages, { 'TEAM-RULE-ONE': 1, 'OWN-MEMORY-ONE': 1 })
  const followed = await task.turn('And the quarterly report color again?', [])

  sent('later in the Task', followed.last.messages, { 'TEAM-RULE-ONE': 1, 'OWN-MEMORY-ONE': 1 })
  pass('a memory the person marked goes along once in a private Task')

  for (const name of ['e2e-team-skill', 'e2e-own-skill']) {
    const path = `{{<name>${name}</name>[\\s\\S]*?<location>(.*?)</location>}}`
    const used = await agent.turn(`Use ${name}`, [{ tool: 'read', args: { path } }])

    must(
      JSON.stringify(used.last.messages.at(-1)).includes(`BODY-OF-${name}`),
      `the body of ${name}, got ${JSON.stringify(used.last.messages.at(-1))}`,
    )
    must(used.cards.length === 0, `no card to read ${name}, got ${JSON.stringify(used.cards)}`)
  }
  pass('a team skill and a personal one are listed with their place and read without a card')

  const folder = '{{A skill listed without a location is in (/[^\\s<>]+)/<name>}}'
  const builtIn = await agent.turn('Use aws', [
    { tool: 'read', args: { path: `${folder}/aws/SKILL.md` } },
  ])

  must(
    /name: aws\b/u.test(String(builtIn.last.messages.at(-1).content)),
    `the skill aws, got ${JSON.stringify(builtIn.last.messages.at(-1)).slice(0, 500)}`,
  )
  must(builtIn.cards.length === 0, 'no card to read a skill of Mexerica')
  pass('a skill of Mexerica is read from the folder said once for all of them')

  const file = await attach(stack, 'notes.txt', Buffer.from('FILE-CONTENT-ONE'), 'text/plain')
  const opened = await agent.turn(
    'Read the file',
    [{ tool: 'read', args: { path: '{{(?:file://)?(/[^\\s"<>)]*notes\\.txt)}}' } }],
    { parts: [file] },
  )

  must(
    JSON.stringify(opened.last.messages.at(-1)).includes('FILE-CONTENT-ONE'),
    `the attached file, got ${JSON.stringify(opened.last.messages.slice(-3))}`,
  )
  pass(`an attached file is opened on the computer (cards: ${String(opened.cards.length)})`)

  const photo = await attach(stack, 'photo.png', Buffer.from(PNG, 'base64'), 'image/png')

  await agent.turn(
    'See the image',
    [{ tool: 'read', args: { path: '{{file://(/[^\\s"<>)]*photo\\.png)}}' } }],
    { parts: [photo] },
  )

  must(
    count(requests().at(-1)!.messages, `data:image/png;base64,${PNG}`) === 1,
    `the image itself to reach Mexerica AI, got ${JSON.stringify(requests().at(-1)!.messages).slice(-2000)}`,
  )
  pass('an attached image reaches a Mexerica AI model that takes images')

  await agent.turn(`LONG-ONE ${LONG}`, [])
  await agent.turn(`LONG-TWO ${LONG}`, [], { usage: [125_000, 0, 10] })
  const after = await agent.turn('AFTER-SUMMARY', [])

  sent('after the automatic summary', after.last.messages, {
    ...once,
    'PI-SUMMARY': 1,
    'AFTER-SUMMARY': 1,
    'FIRST-MESSAGE': 0,
  })
  pass('the rules are still sent once after Pi’s automatic summary, and the summary once')

  await computer.stop()
  await computer.start()
  await until('Pi back', () => piOn(stack, computer.deviceId), 90_000)
  const again = await agent.turn('AFTER-RESTART', [])

  sent('after the computer started again', again.last.messages, {
    ...once,
    'PI-SUMMARY': 1,
    'AFTER-SUMMARY': 1,
    'AFTER-RESTART': 1,
  })
  pass('the same after the computer starts again, with the history once')
})
