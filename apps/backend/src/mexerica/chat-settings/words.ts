/** The languages the apps offer; anything else reads English. */
export type Lang = 'en' | 'pt' | 'es' | 'fr' | 'id' | 'ja' | 'ko' | 'th' | 'zhCN' | 'zhTW'

/** One text in every language the apps offer. */
export type Words = Record<Lang, string>

const SHORT: readonly Lang[] = ['pt', 'es', 'fr', 'id', 'ja', 'ko', 'th']

export function langOf(locale: string | undefined): Lang {
  const tag = (locale ?? '').toLowerCase().replace('_', '-')

  if (tag.startsWith('zh')) return /^zh-(?:tw|hk|mo|hant)/u.test(tag) ? 'zhTW' : 'zhCN'
  if (tag.startsWith('in')) return 'id'

  return SHORT.find((lang) => tag === lang || tag.startsWith(`${lang}-`)) ?? 'en'
}

export const say = (words: Words, locale: string | undefined) => words[langOf(locale)]

export const SWITCH_WORDS: Record<'on' | 'off', Words> = {
  on: {
    en: 'On',
    pt: 'Ligada',
    es: 'Activada',
    fr: 'Activée',
    id: 'Aktif',
    ja: 'オン',
    ko: '켜짐',
    th: 'เปิด',
    zhCN: '开启',
    zhTW: '開啟',
  },
  off: {
    en: 'Off',
    pt: 'Desligada',
    es: 'Desactivada',
    fr: 'Désactivée',
    id: 'Nonaktif',
    ja: 'オフ',
    ko: '꺼짐',
    th: 'ปิด',
    zhCN: '关闭',
    zhTW: '關閉',
  },
}

export type Outcome = 'done' | 'failed' | 'refused' | 'expired' | 'changed'

/** The card's answer, as the person reads it in the conversation; `{setting}` is the label. */
export const DECISION_WORDS: Record<Outcome, Words> = {
  done: {
    en: 'Authorized in the card: {setting} was changed.',
    pt: 'Autorizado no cartão: a mudança em {setting} foi feita.',
    es: 'Autorizado en la tarjeta: se cambió {setting}.',
    fr: 'Autorisé dans la carte : la modification de {setting} est faite.',
    id: 'Diizinkan di kartu: perubahan {setting} sudah dilakukan.',
    ja: 'カードで許可されました：{setting} を変更しました。',
    ko: '카드에서 허용됨: {setting}을(를) 변경했습니다.',
    th: 'อนุญาตในการ์ดแล้ว: เปลี่ยน{setting}แล้ว',
    zhCN: '已在卡片中授权：{setting}已更改。',
    zhTW: '已在卡片中授權：{setting}已變更。',
  },
  failed: {
    en: 'Authorized in the card, but Mexerica could not change {setting}: nothing changed.',
    pt: 'Autorizado no cartão, mas o Mexerica não conseguiu alterar {setting}: nada mudou.',
    es: 'Autorizado en la tarjeta, pero Mexerica no pudo cambiar {setting}: no cambió nada.',
    fr: 'Autorisé dans la carte, mais Mexerica n’a pas pu modifier {setting} : rien n’a changé.',
    id: 'Diizinkan di kartu, tetapi Mexerica tidak bisa mengubah {setting}: tidak ada yang berubah.',
    ja: 'カードで許可されましたが、Mexerica は {setting} を変更できませんでした。何も変わっていません。',
    ko: '카드에서 허용되었지만 Mexerica가 {setting}을(를) 변경하지 못했습니다. 바뀐 것은 없습니다.',
    th: 'อนุญาตในการ์ดแล้ว แต่ Mexerica เปลี่ยน{setting}ไม่ได้: ไม่มีอะไรเปลี่ยน',
    zhCN: '已在卡片中授权，但 Mexerica 无法更改{setting}：没有任何变化。',
    zhTW: '已在卡片中授權，但 Mexerica 無法變更{setting}：沒有任何變更。',
  },
  refused: {
    en: 'Kept as it is: nothing changed in {setting}.',
    pt: 'Mantido como está: nada mudou em {setting}.',
    es: 'Se mantuvo como está: no cambió nada en {setting}.',
    fr: 'Conservé tel quel : rien n’a changé dans {setting}.',
    id: 'Dibiarkan seperti semula: tidak ada yang berubah pada {setting}.',
    ja: 'そのままにしました：{setting} は変わっていません。',
    ko: '그대로 유지함: {setting}은(는) 바뀌지 않았습니다.',
    th: 'คงไว้ตามเดิม: {setting}ไม่มีการเปลี่ยนแปลง',
    zhCN: '保持不变：{setting}没有变化。',
    zhTW: '維持不變：{setting}沒有變更。',
  },
  expired: {
    en: 'The card expired before it was authorized: nothing changed.',
    pt: 'O cartão venceu antes da autorização: nada mudou.',
    es: 'La tarjeta venció antes de autorizarse: no cambió nada.',
    fr: 'La carte a expiré avant l’autorisation : rien n’a changé.',
    id: 'Kartu kedaluwarsa sebelum diizinkan: tidak ada yang berubah.',
    ja: '許可される前にカードの期限が切れました。何も変わっていません。',
    ko: '허용되기 전에 카드가 만료되었습니다. 바뀐 것은 없습니다.',
    th: 'การ์ดหมดอายุก่อนได้รับอนุญาต: ไม่มีอะไรเปลี่ยน',
    zhCN: '卡片在授权前已过期：没有任何变化。',
    zhTW: '卡片在授權前已過期：沒有任何變更。',
  },
  changed: {
    en: '{setting} changed since it was proposed: nothing changed.',
    pt: '{setting} mudou depois da proposta: nada mudou.',
    es: '{setting} cambió después de la propuesta: no cambió nada.',
    fr: '{setting} a changé depuis la proposition : rien n’a changé.',
    id: '{setting} berubah sejak diusulkan: tidak ada yang berubah.',
    ja: '提案のあとに {setting} が変わりました。何も変わっていません。',
    ko: '제안 이후 {setting}이(가) 바뀌었습니다. 바뀐 것은 없습니다.',
    th: '{setting}เปลี่ยนไปหลังจากที่เสนอ: ไม่มีอะไรเปลี่ยน',
    zhCN: '{setting}在提议后已变化：没有任何变化。',
    zhTW: '{setting}在提議後已變更：沒有任何變更。',
  },
}
