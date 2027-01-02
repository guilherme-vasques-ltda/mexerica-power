const TO =
  'to|para|pour|à|a|an|aan|till|til|do|kime|кому|宛先|收件人|收件者|받는 ?사람|ถึง|kepada|đến|إلى|بنام|প্রতি|प्रति'
const NAMES =
  `(?:${TO}|recipients?|destinat(?:[áa]ri[oa]s?|aires?|ari)|empfänger|odbiorc[ay]|` +
  'получател[ьи]|одержувачі?|alıcı(?:lar)?|penerima|người nhận|ผู้รับ)'
const LINKS = '(?:em|en|in|add)'

export const ADDRESSEE = new RegExp(
  `^(?:${LINKS} )*${NAMES}(?: (?:${LINKS}|${NAMES}))*[\\s:：]*$`,
  'iu',
)

export const ADDRESS = new RegExp(
  `^(?:${TO})[\\s:：]*$|recipient|destinat|empfänger|odbiorc|получател|одержувач|alıcı|penerima|người nhận|ผู้รับ`,
  'iu',
)

const ABOUT =
  'subject|assunto|asunto|objet|sujet|oggetto|betreff|temat|тема|perihal|subjek|konu|chủ đề|' +
  'onderwerp|ämne|emne|件名|제목|主题|主旨|主題|หัวเรื่อง|หัวข้อ|विषय|বিষয়|موضوع'

/** The whole name of the field for what a message is about. */
export const SUBJECT = new RegExp(`^(?:${ABOUT})[\\s:：*]*$`, 'iu')

export const MESSAGE = /\b(?:message|mensagem|mensaje|reply|resposta|chat)\b/u
