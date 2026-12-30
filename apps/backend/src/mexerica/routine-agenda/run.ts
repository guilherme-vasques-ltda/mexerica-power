import { config } from '@/config'
import { appendTranscriptMessages } from '@/lib/agent/db/transcript'
import { systemSender } from '@/lib/agent/message-metadata'
import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { normalizeLanguage } from '@/mexerica/error-copy'
import { savedLanguage } from '@/mexerica/push-copy'

import {
  agendaDestination,
  agendaDestinationFilter,
  agendaDestinationOf,
  agendaUnavailable,
  fenceAgendaBot,
} from './destination'
import { assertAgendaCanRun } from './review'
import { projectAgenda } from './tools'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { SupportedLanguage } from '@/mexerica/error-copy'

const empty: Record<SupportedLanguage, string> = {
  en: 'No automations in the next 7 days.',
  'pt-BR': 'Nenhuma automação nos próximos 7 dias.',
  'pt-PT': 'Nenhuma automação nos próximos 7 dias.',
  es: 'No hay automatizaciones en los próximos 7 días.',
  'es-AR': 'No hay automatizaciones en los próximos 7 días.',
  fr: 'Aucune automatisation dans les 7 prochains jours.',
  de: 'Keine Automatisierungen in den nächsten 7 Tagen.',
  it: 'Nessuna automazione nei prossimi 7 giorni.',
  pl: 'Brak automatyzacji w ciągu najbliższych 7 dni.',
  ru: 'Нет автоматизаций на ближайшие 7 дней.',
  uk: 'Немає автоматизацій на найближчі 7 днів.',
  id: 'Tidak ada otomatisasi dalam 7 hari ke depan.',
  ja: '今後7日間に実行される自動化はありません。',
  ko: '앞으로 7일 동안 실행할 자동화가 없습니다.',
  th: 'ไม่มีระบบอัตโนมัติในอีก 7 วันข้างหน้า',
  'zh-Hans': '未来 7 天没有自动化任务。',
  'zh-Hant': '未來 7 天沒有自動化工作。',
  hi: 'अगले 7 दिनों में कोई ऑटोमेशन नहीं है।',
  bn: 'আগামী ৭ দিনে কোনো অটোমেশন নেই।',
  ur: 'اگلے 7 دنوں میں کوئی آٹومیشن نہیں ہے۔',
  gn: 'Ndaipóri tembiapo ijeheguíva umi 7 ára oúvape.',
}

// Entries are data. Escape Markdown so a trigger's name cannot become an image or link.
const plain = (name: string) =>
  name.replace(/[\\`*_{}[\]()#<>!|~:]/gu, '\\$&').replace(/\s+/gu, ' ')

export async function writeWeeklyAgenda(
  trigger: AgentTrigger,
  target: AgentConversation,
  messageId: string,
  scheduled: boolean,
) {
  assertAgendaCanRun(trigger)
  const { sessionId, userId, teamId } = target

  const destination = agendaDestinationOf(trigger)

  if (!teamId || !trigger._id || !destination || sessionId !== destination.targetSessionId)
    throw agendaUnavailable()
  const linked = await agendaDestination(destination, trigger)

  if (!linked) throw agendaUnavailable()
  const now = new Date()
  const rows = await agentTriggers()
    .find(
      { userId, teamId, enabled: true, triggerType: 'cron', _id: { $ne: trigger._id } },
      { projection: { name: 1, cronExpression: 1, timeZone: 1, expiresAt: 1 } },
    )
    .sort({ _id: 1 })
    .limit(config.agent.triggers.maxPerTeam)
    .toArray()
  const language =
    normalizeLanguage(linked.conversation.metadata?.locale) ??
    (await savedLanguage(userId)) ??
    normalizeLanguage(linked.bot.metadata?.locale) ??
    'en'
  const format = new Intl.DateTimeFormat(language === 'gn' ? 'es' : language, {
    timeZone: trigger.timeZone ?? 'UTC',
    dateStyle: 'medium',
    timeStyle: 'short',
  })
  const list = projectAgenda(rows, now).map(
    ({ name, nextAt }) => `- ${format.format(new Date(nextAt))} · ${plain(name)}`,
  )
  const text = [plain(trigger.name), list.join('\n') || empty[language]].join('\n\n')

  // The regular trigger scheduler delivers this directly to the transcript. It opens no model
  // turn, so even an Agent with full access cannot make an external call on behalf of this agenda.
  const wrote = await appendTranscriptMessages(
    {
      sessionId,
      userId,
      teamId,
      firstMessage: target.firstMessage,
      title: '',
      preserveTitle: true,
      messages: [
        {
          id: messageId,
          role: 'user',
          turnOrigin: 'autonomous',
          metadata: systemSender(`trigger:${trigger._id}`, trigger.name),
          parts: [{ type: 'text', text }],
        },
      ],
    },
    { ...agendaDestinationFilter(destination, trigger), routineAgendaOffer: trigger._id },
    async (session) => {
      await fenceAgendaBot(destination.botId, trigger, session)

      const current = await agentTriggers().updateOne(
        {
          _id: trigger._id,
          routineAgenda: 'accepted',
          ...(scheduled ? { enabled: true } : {}),
          ...triggerConfigRevisionFilter(trigger.configRevision ?? 0),
        },
        { $set: { lastRunAt: now } },
        { session },
      )

      if (!current.matchedCount) throw agendaUnavailable()
    },
  )

  if (!wrote) throw agendaUnavailable()
}
