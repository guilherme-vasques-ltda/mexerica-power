// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  invalid,
  keys,
  label,
  list,
  pathOf,
  readSource,
  report,
  row,
  text,
} from './convert-input.ts'
import { routines } from './convert-routines.ts'
import { collectSkills } from './convert-skills.ts'
import { botAssets, instructions } from './convert-workspace.ts'

import type {
  MigrationBot,
  MigrationChat,
  MigrationManifest,
  MigrationNote,
} from '../../../shared/mexerica/bot-migration.ts'
import type { Assets, Note, Row } from './convert-input.ts'

function privateMemories(agent: Row, note: Note) {
  const facts = new Set<string>()

  if (agent.memories === undefined) note('memory', 'missing')
  note('memory', 'archived', list(agent.archivedMemories).length)
  for (const value of list(agent.memories)) {
    const memory = typeof value === 'string' ? { text: value } : row(value)

    if (memory.archived === true || memory.inclusion === 'archived') {
      note('memory', 'archived')
      continue
    }
    const fact = text(memory.text).trim()

    if (!fact) note('memory', 'invalid')
    else if (fact.length > 500) note('memory', 'limit')
    else if (facts.has(fact)) note('memory', 'duplicate')
    else facts.add(fact)
  }
  note('memory', 'limit', facts.size - 100)

  return [...facts]
}

function safeHint(value: string) {
  return (
    !/\b(?:bearer|password|token|secret|credential|api[ _-]?key)\b/iu.test(value) &&
    !/^(?:sk-|gh[pousr]_|xox[a-z]-|AKIA)/iu.test(value) &&
    !/[a-z0-9]{28}/iu.test(value)
  )
}

function model(agent: Row, note: Note) {
  if (agent.model == null) return {}
  const name = text(agent.model)

  if (safeHint(name) && /^[\w.-]{1,64}(?:\/[\w.-]{1,64})?$/u.test(name)) return { modelHint: name }
  note('settings', 'invalid')

  return {}
}

function connections(settings: Row, note: Note) {
  const names = new Map<string, string>()

  if (settings.mcpServers === undefined) note('settings', 'missing')
  for (const value of list(settings.mcpServers)) {
    const server = row(value)
    const name = text(server.name).trim()
    const key = name.toLowerCase()

    if (!safeHint(name) || !/^\p{L}[\p{L}\p{M}\d _-]{0,63}$/u.test(name))
      note('settings', 'invalid')
    else if (!names.has(key)) names.set(key, name)
  }

  return [...names.values()]
}

function flowKeys(settings: Row, note: Note) {
  const flows = new Map<string, Set<string>>()

  for (const value of list(settings.routineFlows)) {
    const flow = row(value)
    const owner = label(flow.fromAgentKey)
    const steps = flows.get(owner) ?? new Set<string>()

    steps.add(label(flow.routineKey))
    flows.set(owner, steps)
    note('routine', 'flow')
  }
  note('routine', 'flow', list(settings.workflows).length)

  return flows
}

function members(chat: Row, ids: Map<string, string>) {
  const result: string[] = []

  for (const key of list(chat.members)) {
    if (typeof key !== 'string') return
    const member = ids.get(key)

    if (!member || result.includes(member)) return
    result.push(member)
  }
  if (!result.length || result.length > 100) return
  if (chat.lead == null) return { members: result }
  const lead = typeof chat.lead === 'string' && ids.get(chat.lead)

  if (lead && result.includes(lead)) return { members: result, lead }
}

function groups(raw: unknown, ids: Map<string, string>, native: boolean, note: Note) {
  const chats: MigrationChat[] = []
  const next = keys('group')
  const seen = new Set<string>()

  if (raw === undefined) note('group', 'missing')
  for (const entry of list(raw)) {
    const chat = row(entry)
    const people = members(chat, ids)

    note('memory', 'group-memory', list(chat.memories).length)
    note('history', 'history', list(chat.messages).length)
    note('file', 'unsupported', list(chat.files).length)
    if (chat.archived === true) {
      note('group', 'archived')
      continue
    }
    if (!people) {
      note('group', 'missing-member')
      continue
    }
    const key = label(chat.key)
    const name = label(chat.name)

    if (seen.has(key) || name.length > 120) {
      note('group', 'invalid')
      continue
    }
    seen.add(key)
    chats.push({
      key: next(key),
      name,
      ...people,
      instructions: instructions(chat.instructions, note),
      memories: [],
      ...routines(chat, { native, note }),
    })
  }
  note('group', 'limit', chats.length - 100)

  return chats
}

function identity(agent: Row) {
  const key = label(agent.key)
  const name = label(agent.name)

  if (key.includes('/') || key !== agent.key) invalid()

  return { key, name }
}

/** Project an untrusted export onto local, reviewable fields. Native packages use their own reader. */
export function convertMigration(input: Assets): {
  manifest: MigrationManifest
  notes: MigrationNote[]
  files: Assets
} | null {
  const { notes, note } = report()
  const result = readSource(input, note)

  if (!result) return null
  const { root, native, transfer, source } = result
  const settings = root.settings == null ? {} : row(root.settings)
  const flows = flowKeys(settings, note)
  const ids = new Map<string, string>()
  const next = keys('bot')
  const output: Assets = new Map()
  const bots: MigrationBot[] = []

  note('skill', 'shared', list(root.sharedSkills).length)
  if (root.shared != null) note('file', 'shared')
  for (const entry of list(native ? root.bots : root.agents)) {
    const agent = row(entry)
    const { key, name } = identity(agent)

    if (ids.has(key)) invalid()
    if (name.length > 120) {
      note('bot', 'limit')
      continue
    }
    if (agent.history != null) {
      pathOf(agent.history)
      note('history', 'history')
    }
    const local = next(key)
    const { assets, event, link } = botAssets(agent, { input, output, native, transfer, note })

    ids.set(key, local)
    bots.push({
      key: local,
      name,
      ...assets,
      ...model(agent, note),
      memories: privateMemories(agent, note),
      ...routines(agent, { native, note, flows: flows.get(key), event, link }),
    })
  }
  if (!bots.length) invalid()
  note('bot', 'limit', bots.length - 100)
  collectSkills(bots, input, output, note)
  const manifest: MigrationManifest = {
    format: 'nuphos-bot-bundle',
    version: 1,
    source,
    bots,
    chats: groups(native ? root.chats : root.channels, ids, native, note),
    connections: connections(settings, note),
  }

  return { manifest, notes, files: output }
}
