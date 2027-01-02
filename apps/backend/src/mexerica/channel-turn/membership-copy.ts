import { getNuphosUserById } from '@/lib/identity'
import { normalizeLanguage } from '@/mexerica/error-copy'

import type { SupportedLanguage } from '@/mexerica/error-copy'

const COPY: Record<SupportedLanguage, string> = {
  en: 'I can’t reply here because a required team membership is no longer active.',
  'pt-BR': 'Não posso responder aqui porque um vínculo necessário com a equipe terminou.',
  'pt-PT': 'Não posso responder aqui porque um vínculo necessário com a equipa terminou.',
  es: 'No puedo responder aquí porque alguien ya no forma parte del equipo.',
  'es-AR': 'No puedo responder acá porque alguien ya no forma parte del equipo.',
  fr: 'Je ne peux plus répondre ici, car une personne ne fait plus partie de l’équipe.',
  it: 'Non posso rispondere qui perché una persona non fa più parte del team.',
  de: 'Ich kann hier nicht antworten, weil jemand nicht mehr zum Team gehört.',
  pl: 'Nie mogę tu odpowiedzieć, ponieważ jedna z osób nie jest już w zespole.',
  ru: 'Я не могу ответить здесь, потому что один из участников больше не входит в команду.',
  uk: 'Я не можу відповісти тут, бо один з учасників більше не входить до команди.',
  hi: 'मैं यहाँ जवाब नहीं दे सकता क्योंकि एक सदस्य अब टीम में नहीं है।',
  bn: 'আমি এখানে উত্তর দিতে পারছি না, কারণ একজন সদস্য আর দলে নেই।',
  ur: 'میں یہاں جواب نہیں دے سکتا کیونکہ ایک رکن اب ٹیم میں نہیں ہے۔',
  gn: 'Ndaikatúi ambohovái ko’ápe, peteĩ tapicha noĩvéima rupi atyguápe.',
  id: 'Saya tidak bisa membalas di sini karena salah satu orang sudah keluar dari tim.',
  ja: 'チームを離れたメンバーがいるため、ここでは返信できません。',
  ko: '팀을 떠난 멤버가 있어 여기에서 답장할 수 없습니다.',
  th: 'ฉันตอบที่นี่ไม่ได้เพราะมีคนไม่ได้เป็นสมาชิกทีมแล้ว',
  'zh-Hans': '有人已不再是团队成员，我无法在这里回复。',
  'zh-Hant': '有人已不再是團隊成員，我無法在這裡回覆。',
}

export async function channelMembershipNotice(userId: string): Promise<string> {
  const user = await getNuphosUserById(userId).catch(() => null)

  return COPY[normalizeLanguage(user?.language) ?? 'en']
}
