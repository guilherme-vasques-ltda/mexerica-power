import { ObjectId } from 'mongodb'

import { canManageTrigger } from '@/lib/agent/trigger-access'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { triggerListFilter } from '@/lib/agent/trigger-service/list-filter'
import { getTeamMembership } from '@/lib/identity/teams'
import { canManageTeamInstructions } from '@/lib/instructions/schema'
import { findScopeInstructions } from '@/lib/instructions/service'

import { clean } from './catalog-base'
import { say, SWITCH_WORDS } from './words'

import type { Editable, SettingScope } from './catalog-base'

const MANAGERS = new Set(['ADMINISTRATOR', 'EDITOR'])

export const teamName: Editable = {
  id: 'team.name',
  kind: 'propose',
  label: {
    en: 'Team name',
    pt: 'Nome do time',
    es: 'Nombre del equipo',
    fr: 'Nom de l’équipe',
    id: 'Nama tim',
    ja: 'チーム名',
    ko: '팀 이름',
    th: 'ชื่อทีม',
    zhCN: '团队名称',
    zhTW: '團隊名稱',
  },
  about:
    "This team's name, 1 to 80 characters. Only the team's administrators and editors change it.",
  async read(scope) {
    const current = await teamName.resolve(scope)

    return typeof current === 'string' ? current : { current: current.display }
  },
  async resolve(scope) {
    const membership = await getTeamMembership(scope.userId, scope.teamId)

    if (!membership) return 'You are not in this team.'
    if (!MANAGERS.has(membership.role))
      return "Only the team's administrators and editors can change its name."
    const name = membership.team.name

    return {
      targetName: clean(name, 80),
      value: name,
      display: clean(name, 80),
      botId: scope.teamId,
    }
  },
  canonical(next) {
    const name = clean(next, 81)

    return name && name.length <= 80 ? name : null
  },
  check: (next, current) => (next === current.value.trim() ? 'That is already its name.' : null),
  request(scope, _current, next) {
    return {
      method: 'PATCH',
      path: `/teams/${encodeURIComponent(scope.teamId)}`,
      body: { name: next },
    }
  },
  displayOf: (next) => next,
}

const SWITCH = [
  { value: 'on', name: 'On' },
  { value: 'off', name: 'Off' },
]

const LISTED = 100

/** The automations the person may switch, newest first; one of them when `id` is passed. */
async function managedTriggers(scope: SettingScope, id?: string) {
  if (id !== undefined && !ObjectId.isValid(id)) return { rows: [], total: 0 }
  if (!(await getTeamMembership(scope.userId, scope.teamId))) return { rows: [], total: 0 }
  const filter = triggerListFilter({ userId: scope.userId, teamId: scope.teamId })
  const all = await agentTriggers()
    .find(id === undefined ? filter : { $and: [filter, { _id: new ObjectId(id) }] })
    .sort({ createdAt: -1 })
    .toArray()
  const rows = all
    .filter((trigger) => canManageTrigger(trigger, scope.userId))
    .map((trigger) => ({
      id: trigger._id.toHexString(),
      name: trigger.name,
      enabled: trigger.enabled,
    }))

  return { rows, total: rows.length }
}

export const automationEnabled: Editable = {
  id: 'automation.enabled',
  kind: 'propose',
  label: {
    en: 'Automation on or off',
    pt: 'Automação ligada ou desligada',
    es: 'Automatización activada o desactivada',
    fr: 'Automatisation activée ou désactivée',
    id: 'Otomatisasi aktif atau nonaktif',
    ja: '自動化のオン／オフ',
    ko: '자동화 켜기 또는 끄기',
    th: 'เปิดหรือปิดระบบอัตโนมัติ',
    zhCN: '自动化开启或关闭',
    zhTW: '自動化開啟或關閉',
  },
  about:
    'Turns one of your automations on or off. Read it first: pass `key` with the automation `triggerId` and `value` `on` or `off`.',
  key: { name: 'triggerId', about: 'The automation to switch, as `triggerId` from the read.' },
  async read(scope) {
    const { rows, total } = await managedTriggers(scope)

    return {
      ...(total > LISTED && {
        note: `Only the newest ${String(LISTED)} of ${String(total)} are listed: the others are switched in Automations.`,
      }),
      automations: rows.slice(0, LISTED).map((trigger) => ({
        triggerId: trigger.id,
        name: clean(trigger.name ?? '', 100),
        current: trigger.enabled ? 'on' : 'off',
      })),
    }
  },
  async resolve(scope, key) {
    if (!key) return 'Pass `key` with the automation `triggerId` from the read.'
    const [trigger] = (await managedTriggers(scope, key)).rows

    if (!trigger) return 'You have no automation with that `triggerId` that you can switch.'
    const value = trigger.enabled ? 'on' : 'off'

    return {
      targetName: clean(trigger.name ?? '', 100) || '—',
      value,
      display: value,
      choices: SWITCH,
      botId: key,
    }
  },
  canonical: (next) => (next === 'on' || next === 'off' ? next : null),
  check: (next, current) => (next === current.value ? `It is already ${next}.` : null),
  request(scope, _current, next, key) {
    return {
      method: 'PATCH',
      path: `/agent/triggers/${encodeURIComponent(key ?? '')}`,
      body: { teamId: scope.teamId, enabled: next === 'on' },
    }
  },
  displayOf: (next) => next,
  shownIn(display, locale) {
    return display === 'on' || display === 'off' ? say(SWITCH_WORDS[display], locale) : display
  },
}

/** Longer team instructions are changed in Settings until every app reads longer cards. */
const TEAM_INSTRUCTION_MAX = 500

/** The team's instructions, when the person may change them; a reason otherwise. */
async function teamInstructions(scope: SettingScope) {
  if (!ObjectId.isValid(scope.teamId)) return 'You are not in this team.'
  const membership = await getTeamMembership(scope.userId, scope.teamId)

  if (!membership) return 'You are not in this team.'
  if (!canManageTeamInstructions(membership.role))
    return "Only the team's administrators and editors can change its instructions."

  return findScopeInstructions(new ObjectId(scope.teamId), 'team', scope.userId)
}

export const teamInstruction: Editable = {
  id: 'team.instructions',
  kind: 'propose',
  label: {
    en: 'Team instruction',
    pt: 'Instrução do time',
    es: 'Instrucción del equipo',
    fr: 'Instruction de l’équipe',
    id: 'Instruksi tim',
    ja: 'チームの指示',
    ko: '팀 지침',
    th: 'คำสั่งของทีม',
    zhCN: '团队指令',
    zhTW: '團隊指示',
  },
  about: `The text of one of this team's instructions, complete, up to ${String(TEAM_INSTRUCTION_MAX)} characters: the new text replaces the old one. Read it first: pass \`key\` with the \`instructionId\`. New or deleted instructions are made in Settings.`,
  key: {
    name: 'instructionId',
    about: 'The team instruction to change, as `instructionId` from the read.',
  },
  async read(scope) {
    const rows = await teamInstructions(scope)

    if (typeof rows === 'string') return rows

    return {
      instructions: rows.map((row) => ({
        instructionId: row._id.toHexString(),
        title: clean(row.title, 120),
        enabled: row.enabled,
        current: row.content.length > TEAM_INSTRUCTION_MAX ? null : row.content,
      })),
    }
  },
  async resolve(scope, key) {
    if (!key) return 'Pass `key` with the `instructionId` from the read.'
    const rows = await teamInstructions(scope)

    if (typeof rows === 'string') return rows
    const row = rows.find((entry) => entry._id.toHexString() === key)

    if (!row) return 'This team has no instruction with that `instructionId`.'
    if (row.content.length > TEAM_INSTRUCTION_MAX)
      return 'This instruction is longer than the card can show: the person changes it in Settings.'

    return {
      targetName: clean(row.title, 120) || '—',
      value: row.content,
      display: row.content,
      botId: key,
    }
  },
  canonical(next) {
    const text = next.trim()

    return text && text.length <= TEAM_INSTRUCTION_MAX ? text : null
  },
  check: (next, current) => (next === current.value.trim() ? 'That is already its text.' : null),
  request(scope, _current, next, key) {
    return {
      method: 'PATCH',
      path: `/teams/${encodeURIComponent(scope.teamId)}/instructions/${encodeURIComponent(key ?? '')}`,
      body: { content: next },
    }
  },
  displayOf: (next) => next,
}
