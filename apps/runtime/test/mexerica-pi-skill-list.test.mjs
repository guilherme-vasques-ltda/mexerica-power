import assert from 'node:assert/strict'
import { test } from 'node:test'

import notices, { shortSkillList } from '../image/mexerica/pi-notices.mjs'

const skill = (name, folder, slash = '/') =>
  `  <skill>\n    <name>${name}</name>\n    <description>Does ${name}.</description>\n    <location>${folder}${slash}${name}${slash}SKILL.md</location>\n  </skill>\n`
const listed = (...skills) =>
  `RULES\n\n<skills>\nUse the read tool.\n\n<available_skills>\n${skills.join('')}</available_skills>\n</skills>\n\n<cwd>\n/work\n</cwd>\n`

test('the folder most skills share is said once, and any other skill keeps its place', () => {
  const team = '/home/ana/work/.agents/skills'
  const own = '/home/ana/personal-skills/.claude/skills'
  const short = shortSkillList(listed(skill('aws', team), skill('mine', own), skill('figma', team)))
  assert.equal(short.split(team).length - 1, 1)
  assert.match(
    short,
    /without a location is in \/home\/ana\/work\/\.agents\/skills\/<name>\/SKILL\.md/u,
  )
  assert.ok(short.includes(`<location>${own}/mine/SKILL.md</location>`))
  for (const name of ['aws', 'mine', 'figma'])
    assert.ok(short.includes(`<name>${name}</name>\n    <description>Does ${name}.</description>`))
  assert.ok(short.startsWith('RULES\n') && short.endsWith('<cwd>\n/work\n</cwd>\n'))
  assert.equal(shortSkillList(short), short)
})

test('the same with the paths of Windows', () => {
  const team = 'C:\\Users\\Ana\\work\\.agents\\skills'
  const short = shortSkillList(listed(skill('aws', team, '\\'), skill('figma', team, '\\')))
  assert.ok(short.includes(`is in ${team}\\<name>\\SKILL.md`))
  assert.ok(!short.includes('<location>'))
})

test('a prompt with no skills, with one, or with a skill in a folder of another name stays as it is', () => {
  const other = skill('aws', '/a').replace('/aws/SKILL', '/elsewhere/SKILL')
  for (const prompt of ['RULES', listed(skill('aws', '/a')), listed(other, other)])
    assert.equal(shortSkillList(prompt), prompt)
})

test('Pi sends the short list, and a session with no tools keeps its own instructions', () => {
  const on = {}
  notices({ on: (name, run) => (on[name] = run) })
  const prompt = listed(skill('aws', '/a'), skill('figma', '/a'))
  assert.equal(on.before_agent_start({ systemPrompt: prompt }).systemPrompt, shortSkillList(prompt))
  assert.equal(on.before_agent_start({ systemPrompt: 'ANSWER' }).systemPrompt, 'ANSWER')
})
