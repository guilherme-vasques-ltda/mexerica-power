// The card the person answers before a Bot changes or deletes something in Neon, or reads a password
// there. It asks even with Full Access, and only where the person is there to answer.
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'

import { SHOWN_COMMAND_CHARS } from '../command-guard/refusals'
import { askChatCardOutcome, defaultAccessCardDeps } from '../computer-access/access-card'
import { COMMAND_CARD_WAIT_MS, runInOwnerBotChat } from '../computer-access/command-approval'
import { savedLanguage } from '../push-copy'

import type { NeonPlan } from './neon-tools'
import type { CardOutcome } from '../computer-access/access-card'
import type { SupportedLanguage } from '../error-copy'
import type { AgentRef } from '@/lib/agents/identity'

type Kind = NonNullable<NeonPlan['card']>
type Asked = {
  kind: Kind
  project: string
  name: string
  args: Record<string, unknown>
}

const QUESTION: Record<Kind, Record<SupportedLanguage, string>> = {
  change: {
    en: 'Change or delete in the Neon project {project}: {action}',
    'pt-BR': 'Alterar ou apagar no projeto {project} do Neon: {action}',
    'pt-PT': 'Alterar ou apagar no projeto {project} do Neon: {action}',
    es: 'Cambiar o eliminar en el proyecto {project} de Neon: {action}',
    'es-AR': 'Cambiar o eliminar en el proyecto {project} de Neon: {action}',
    fr: 'Modifier ou supprimer dans le projet Neon {project} : {action}',
    it: 'Modificare o eliminare nel progetto Neon {project}: {action}',
    de: 'Im Neon-Projekt {project} ändern oder löschen: {action}',
    pl: 'Zmień lub usuń w projekcie Neon {project}: {action}',
    ru: 'Изменить или удалить в проекте Neon {project}: {action}',
    uk: 'Змінити або видалити в проєкті Neon {project}: {action}',
    hi: 'Neon प्रोजेक्ट {project} में बदलें या हटाएँ: {action}',
    bn: 'Neon প্রকল্প {project}-এ পরিবর্তন করুন বা মুছুন: {action}',
    ur: 'Neon پروجیکٹ {project} میں تبدیل یا حذف کریں: {action}',
    gn: 'Emoambue térã embogue proyecto Neon {project}-pe: {action}',
    id: 'Ubah atau hapus di proyek Neon {project}: {action}',
    ja: 'Neonプロジェクト {project} で変更または削除: {action}',
    ko: 'Neon 프로젝트 {project}에서 변경 또는 삭제: {action}',
    th: 'เปลี่ยนแปลงหรือลบในโปรเจกต์ Neon {project}: {action}',
    'zh-Hans': '在 Neon 项目 {project} 中更改或删除：{action}',
    'zh-Hant': '在 Neon 專案 {project} 中變更或刪除：{action}',
  },
  secret: {
    en: 'Show this Agent a password of the Neon project {project}: {action}',
    'pt-BR': 'Mostrar a este Agente uma senha do projeto {project} do Neon: {action}',
    'pt-PT': 'Mostrar a este Agente uma palavra-passe do projeto {project} do Neon: {action}',
    es: 'Mostrar a este Agente una contraseña del proyecto {project} de Neon: {action}',
    'es-AR': 'Mostrarle a este Agente una contraseña del proyecto {project} de Neon: {action}',
    fr: 'Montrer à cet Agent un mot de passe du projet Neon {project} : {action}',
    it: 'Mostrare a questo Agente una password del progetto Neon {project}: {action}',
    de: 'Diesem Agenten ein Passwort des Neon-Projekts {project} zeigen: {action}',
    pl: 'Pokaż temu Agentowi hasło projektu Neon {project}: {action}',
    ru: 'Показать этому Агенту пароль проекта Neon {project}: {action}',
    uk: 'Показати цьому Агенту пароль проєкту Neon {project}: {action}',
    hi: 'इस एजेंट को Neon प्रोजेक्ट {project} का पासवर्ड दिखाएँ: {action}',
    bn: 'এই এজেন্ট-কে Neon প্রকল্প {project}-এর একটি পাসওয়ার্ড দেখান: {action}',
    ur: 'اس ایجنٹ کو Neon پروجیکٹ {project} کا پاس ورڈ دکھائیں: {action}',
    gn: 'Ehechauka ko Agente-pe proyecto Neon {project} ñe’ẽñemi: {action}',
    id: 'Tampilkan kata sandi proyek Neon {project} kepada Agen ini: {action}',
    ja: 'Neonプロジェクト {project} のパスワードをこのエージェントに表示: {action}',
    ko: '이 에이전트에게 Neon 프로젝트 {project}의 비밀번호 표시: {action}',
    th: 'แสดงรหัสผ่านของโปรเจกต์ Neon {project} ให้ เอเจนต์ นี้: {action}',
    'zh-Hans': '向此智能体显示 Neon 项目 {project} 的密码：{action}',
    'zh-Hant': '向此智慧體顯示 Neon 專案 {project} 的密碼：{action}',
  },
}

const HIDDEN = /secret|password|token|environment|^zip$/iu
/** Characters that show as nothing, or turn the text around, so what is shown is what is sent. */
const UNSEEN = /[^\P{C}\n]/gu

function shown(name: string, value: unknown): string {
  if (HIDDEN.test(name)) return '•••'
  if (Array.isArray(value)) return value.map((each) => shown('', each)).join('; ')
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .map(([key, each]) => `${key}: ${shown(key, each)}`)
      .join(', ')}}`

  return typeof value === 'string' ? value : JSON.stringify(value)
}

/** The function and everything it is called with, in one text. */
function actionOf({ name, args }: Asked) {
  const title = name.replaceAll('_', ' ')
  const fields = Object.entries(args)
    .filter(([key, value]) => key !== 'project_id' && value !== undefined)
    .map(([key, value]) => `${key}: ${shown(key, value)}`)

  return [title.charAt(0).toUpperCase() + title.slice(1), ...fields]
    .join(' · ')
    .replaceAll(UNSEEN, '�')
}

export const neonCardLine = (language: SupportedLanguage, asked: Asked) =>
  QUESTION[asked.kind][language]
    .replace('{project}', () => asked.project)
    .replace('{action}', () => actionOf(asked))

export type NeonCardDeps = {
  /** Whether the person is there: they wrote this turn, or their post in the Bot's own chat woke it. */
  attended: (agent: AgentRef, teamId: string) => Promise<boolean>
  ask: (agent: AgentRef, line: string) => Promise<CardOutcome>
  language: typeof savedLanguage
}

const defaultDeps: NeonCardDeps = {
  attended: async (agent, teamId) => {
    const { turnOrigin } = await resolvePreviewToolContext({ ...agent, teamId })

    if (turnOrigin === 'user') return true
    const chat = await runInOwnerBotChat(agent.sessionId, agent.userId)

    return chat !== null && chat.schedule === undefined
  },
  ask: (agent, line) =>
    askChatCardOutcome(
      agent,
      { toolName: 'neon_change', line, deviceId: 'neon', access: 'command' },
      { ...defaultAccessCardDeps, timeoutMs: COMMAND_CARD_WAIT_MS },
    ),
  language: savedLanguage,
}

/** Null after a yes on the card, else what the Bot is told; nothing was sent to Neon then. */
export async function askNeonCard(
  agent: AgentRef,
  teamId: string,
  asked: Asked,
  deps: NeonCardDeps = defaultDeps,
): Promise<string | null> {
  if (!(await deps.attended(agent, teamId).catch(() => false)))
    return 'Not run: this needs the person to approve it in the conversation, and nobody is here to do it in this automatic turn. Nothing was sent to Neon.'
  const { length } = actionOf(asked)

  if (length > SHOWN_COMMAND_CHARS)
    return `Not run: this is too long to show whole for approval (${String(length)} characters, at most ${String(SHOWN_COMMAND_CHARS)}). Split it into smaller calls. Nothing was sent to Neon.`
  const language = (await deps.language(agent.userId).catch(() => null)) ?? 'en'
  const outcome = await deps
    .ask(agent, neonCardLine(language, asked))
    .catch(() => 'rejected' as const)

  if (outcome === 'approved') return null

  return outcome === 'unanswered'
    ? 'Not run: nobody answered the approval in time. Tell the person to ask again when they are here, and do not ask again in this turn. Nothing was sent to Neon.'
    : 'Not run: the person did not approve it in the conversation. Nothing was sent to Neon.'
}
