import { isSetupScript } from '@/lib/agent/bot-starters'
import { mexeriquinhaRole } from '@/lib/agent/mexeriquinhas'
import { stripPromptControlChars } from '@/lib/agent/prompt-text'

import { clean, ownBot } from './catalog-base'

import type { Editable } from './catalog-base'

export const botName: Editable = {
  id: 'bot.name',
  kind: 'propose',
  label: {
    en: 'Agent name',
    pt: 'Nome do Agente',
    es: 'Nombre del Agente',
    fr: 'Nom de l’Agent',
    id: 'Nama Agen',
    ja: 'エージェントの名前',
    ko: '에이전트 이름',
    th: 'ชื่อ เอเจนต์',
    zhCN: '智能体名称',
    zhTW: '智慧體名稱',
  },
  about: "This Bot's name, 1 to 120 characters.",
  async read(scope) {
    const current = await botName.resolve(scope)

    return typeof current === 'string' ? current : { current: current.display }
  },
  async resolve(scope) {
    const bot = await ownBot(scope)

    if (typeof bot === 'string') return bot
    const title = clean(bot.title ?? '', 120)

    return {
      targetName: title || 'Agent',
      value: bot.title ?? '',
      display: title,
      botId: bot.sessionId,
    }
  },
  canonical(next) {
    const name = stripPromptControlChars(next).replace(/\s+/gu, ' ').trim()

    return name && name.length <= 120 ? name : null
  },
  check(next, current) {
    if (next === current.value.trim()) return 'That is already its name.'

    return null
  },
  request(scope, current, next) {
    return {
      method: 'PATCH',
      path: `/agent/conversations/${encodeURIComponent(current.botId)}/title?teamId=${encodeURIComponent(scope.teamId)}`,
      body: { title: next },
    }
  },
  displayOf: (next) => next,
}

const faceName = (id: string) => clean(mexeriquinhaRole(id)?.name ?? id, 100)

export const botAvatar: Editable = {
  id: 'bot.avatar',
  kind: 'propose',
  label: {
    en: 'Agent face',
    pt: 'Rosto do Agente',
    es: 'Cara del Agente',
    fr: 'Visage de l’Agent',
    id: 'Wajah Agen',
    ja: 'エージェントの顔',
    ko: '에이전트 얼굴',
    th: 'หน้าตาของ เอเจนต์',
    zhCN: '智能体头像',
    zhTW: '智慧體頭像',
  },
  about: "This Bot's face, by role id: the same ids listed for create_bot's avatar.",
  async read(scope) {
    const current = await botAvatar.resolve(scope)

    return typeof current === 'string' ? current : { current: current.value }
  },
  async resolve(scope) {
    const bot = await ownBot(scope)

    if (typeof bot === 'string') return bot
    const avatar = bot.avatar ?? ''

    return {
      targetName: clean(bot.title ?? '', 120) || 'Agent',
      value: avatar,
      display: faceName(avatar),
      botId: bot.sessionId,
    }
  },
  canonical: (next) => (mexeriquinhaRole(next.trim()) ? next.trim() : null),
  check: (next, current) => (next === current.value ? 'That is already its face.' : null),
  request(scope, current, next) {
    return {
      method: 'PATCH',
      path: `/agent/conversations/${encodeURIComponent(current.botId)}/avatar?teamId=${encodeURIComponent(scope.teamId)}`,
      body: { avatar: next },
    }
  },
  displayOf: (next) => faceName(next),
}

/**
 * What a card shows whole, before and after: an app one version behind reads no more. Longer
 * instructions are changed in Bot details until every app reads longer cards.
 */
const INSTRUCTIONS_MAX = 500

export const botInstructionsSetting: Editable = {
  id: 'bot.instructions',
  kind: 'propose',
  label: {
    en: 'Agent instructions',
    pt: 'Instruções do Agente',
    es: 'Instrucciones del Agente',
    fr: 'Instructions de l’Agent',
    id: 'Instruksi Agen',
    ja: 'エージェントの指示',
    ko: '에이전트 지침',
    th: 'คำสั่งของ เอเจนต์',
    zhCN: '智能体指令',
    zhTW: '智慧體指示',
  },
  about: `This Bot's standing instructions, complete, up to ${String(INSTRUCTIONS_MAX)} characters: the new text replaces the old one.`,
  async read(scope) {
    const current = await botInstructionsSetting.resolve(scope)

    return typeof current === 'string' ? current : { current: current.display }
  },
  async resolve(scope) {
    const bot = await ownBot(scope)

    if (typeof bot === 'string') return bot
    if (!bot.avatar) return 'This conversation has no Bot of yours to change.'
    const instructions = isSetupScript(bot.instructions) ? '' : (bot.instructions ?? '')

    if (instructions.length > INSTRUCTIONS_MAX)
      return 'These instructions are longer than the card can show: the person changes them in Bot details.'

    return {
      targetName: clean(bot.title ?? '', 120) || 'Agent',
      value: instructions,
      display: instructions,
      botId: bot.sessionId,
    }
  },
  canonical(next) {
    const text = next.trim()

    return text.length <= INSTRUCTIONS_MAX ? text : null
  },
  check: (next, current) =>
    next === current.value.trim() ? 'Those are already its instructions.' : null,
  request(scope, current, next) {
    return {
      method: 'PATCH',
      path: `/agent/conversations/${encodeURIComponent(current.botId)}/instructions?teamId=${encodeURIComponent(scope.teamId)}`,
      body: { instructions: next },
    }
  },
  displayOf: (next) => next,
}
