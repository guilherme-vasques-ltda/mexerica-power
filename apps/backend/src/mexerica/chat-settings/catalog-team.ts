import { canManageTrigger } from '@/lib/agent/trigger-access'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { triggerListFilter } from '@/lib/agent/trigger-service/list-filter'
import { getTeamMembership } from '@/lib/identity/teams'

import { clean } from './catalog-base'

import type { Editable, SettingScope } from './catalog-base'

const MANAGERS = new Set(['ADMINISTRATOR', 'EDITOR'])

export const teamName: Editable = {
  id: 'team.name',
  kind: 'propose',
  label: { en: 'Team name', pt: 'Nome do time', es: 'Nombre del equipo' },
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

const SWITCH_WORDS: Record<string, Record<'en' | 'pt' | 'es', string>> = {
  on: { en: 'On', pt: 'Ligada', es: 'Activada' },
  off: { en: 'Off', pt: 'Desligada', es: 'Desactivada' },
}

const SWITCH = [
  { value: 'on', name: 'On' },
  { value: 'off', name: 'Off' },
]

async function managedTriggers(scope: SettingScope) {
  if (!(await getTeamMembership(scope.userId, scope.teamId))) return []
  const rows = await agentTriggers()
    .find(triggerListFilter({ userId: scope.userId, teamId: scope.teamId }))
    .sort({ createdAt: -1 })
    .toArray()

  return rows
    .filter((trigger) => canManageTrigger(trigger, scope.userId))
    .map((trigger) => ({
      id: trigger._id.toHexString(),
      name: trigger.name,
      enabled: trigger.enabled,
    }))
}

export const automationEnabled: Editable = {
  id: 'automation.enabled',
  kind: 'propose',
  label: {
    en: 'Automation on or off',
    pt: 'Automação ligada ou desligada',
    es: 'Automatización activada o desactivada',
  },
  about:
    'Turns one of your automations on or off. Read it first: pass `key` with the automation `triggerId` and `value` `on` or `off`.',
  key: { name: 'triggerId', about: 'The automation to switch, as `triggerId` from the read.' },
  async read(scope) {
    const triggers = await managedTriggers(scope)

    return {
      automations: triggers.slice(0, 50).map((trigger) => ({
        triggerId: trigger.id,
        name: clean(trigger.name ?? '', 100),
        current: trigger.enabled ? 'on' : 'off',
      })),
    }
  },
  async resolve(scope, key) {
    if (!key) return 'Pass `key` with the automation `triggerId` from the read.'
    const trigger = (await managedTriggers(scope)).find((entry) => entry.id === key)

    if (!trigger) return 'You have no automation with that `triggerId` that you can switch.'
    const value = trigger.enabled ? 'on' : 'off'

    return {
      targetName: clean(trigger.name ?? '', 100) || 'Automation',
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
    const words = SWITCH_WORDS[display]
    const lang = (locale ?? '').toLowerCase()

    if (!words) return display

    return lang.startsWith('pt') ? words.pt : lang.startsWith('es') ? words.es : words.en
  },
}
