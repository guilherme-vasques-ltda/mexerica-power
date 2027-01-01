// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A yes or a no to the question on the bar, in the languages of the app. Only the whole answer
// counts: with anything else in it, the person is asking for something different.
import { careOf } from './careful-labels.ts'

import type { BarEnding } from '../../../../../../packages/skyberga/src/bar.ts'

const list = (text: string) => new Set(text.split(/[|\n]/u).flatMap((one) => one.trim() || []))

const YES = list(`
  yes|yep|yeah|ok|okay|sure|go ahead|do it|send|send it|delete it|pay|pay it|confirm
  sim|pode|pode sim|sim pode|isso|claro|confirmo|confirma|confirmar|pode enviar|pode mandar|envia
  enviar|manda|pode apagar|apaga|apagar|pode pagar|paga|pagar|força|podes|avança
  si|dale|claro que si|adelante|confirmar|envialo|borralo|pagalo
  oui|d accord|vas y|confirme|envoie|supprime
  invia|procedi|va bene|conferma
  ja|jawohl|mach das|bestatigen|senden
  tak|dobrze|potwierdzam|wyslij
  да|давай|хорошо|подтверждаю|отправляй
  так|добре|гаразд|підтверджую|надсилай
  ya|iya|boleh|oke|kirim
  はい|うん|いいよ|お願いします|送って
  네|예|응|그래|좋아|보내
  是|是的|好|好的|可以|确认|確認|发送|傳送
  ใช่|ได้|ตกลง|โอเค|ส่งเลย
  हाँ|हां|जी हाँ|जी हां|ठीक है|भेज दो
  হ্যাঁ|হ্যা|ঠিক আছে|পাঠাও
  ہاں|جی ہاں|جی|ٹھیک ہے|بھیج دو
  hee|heẽ|neĩ
`)
const NO = list(`
  no|nope|cancel|cancel it|stop|do not|don t|don t send|don t send it|never mind
  não|agora não|cancela|cancelar|cancele|não envia|não envie|não manda|não apaga|não apague|não paga
  não pague|deixa|deixa pra lá|para|pare
  cancelalo|mejor no|no lo envies|dejalo
  non|annule|annuler|laisse tomber|annulla|lascia stare
  nein|abbrechen|lass es
  nie|anuluj
  нет|не надо|отмена|отмени
  ні|не треба|скасувати|скасуй
  tidak|jangan|batal|batalkan
  いいえ|いや|やめて|キャンセル
  아니|아니요|아니오|취소|하지 마
  不|不要|不用|不是|取消|算了
  ไม่|ไม่ใช่|ไม่ต้อง|ยกเลิก
  नहीं|मत करो|रद्द करो
  না|বাতিল|বাতিল করো
  نہیں|منسوخ|رہنے دو
  nahániri|ani|ejoko
`)

/** Accents are kept apart from the scripts where a mark is part of the letter. */
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/(?<=\p{Script=Latin}\p{M}{0,2})\p{M}/gu, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
const folded = (words: Set<string>) => new Set([...words].map(fold))
const yes = folded(YES)
const no = folded(NO)
const EXTRA = /^(?:skyberga )|(?: skyberga| por favor| please| obrigad[oa])$/gu

/** "Delete it" is no yes to a question about sending. */
function agrees(said: string, kind: BarEnding['kind']) {
  const { sends, deletes, pays } = careOf(said)

  return pays ? kind === 'pay' : deletes ? kind === 'delete' : !sends || kind === 'send'
}

export function answerOf(text: string, kind: BarEnding['kind']): 'yes' | 'no' | null {
  const said = fold(text).replace(EXTRA, '').trim()

  if (yes.has(said)) return agrees(said, kind) ? 'yes' : null

  return no.has(said) ? 'no' : null
}
