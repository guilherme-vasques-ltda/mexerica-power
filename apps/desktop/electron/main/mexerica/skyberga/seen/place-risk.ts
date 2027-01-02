// What is at a place of the picture, and whether the person is asked before it is pressed. What the AI
// says of it is one more reason to ask, never one to go ahead.
import { approves } from '../../../../../shared/mexerica/skyberga-saved/approves.ts'
import { books } from '../booking-labels.ts'
import { careOf } from '../careful-labels.ts'
import { paysNow } from '../pay-labels.ts'
import { mayFinish } from './finish-words.ts'

import type { Bounds } from '../../../../../../../packages/skyberga/src/v1.2.ts'
import type { AxSnapshot } from '../ax-resolver.ts'
import type { OcrLabel } from '../label-match.ts'
import type { SeenAt } from './pictures.ts'

type Node = AxSnapshot['nodes'][number]
const PRESSED =
  /^AX(?:Button|Link|MenuItem|MenuButton|PopUpButton|CheckBox|RadioButton|TabButton|Switch)$/u
const TAKES_TEXT = /^AX(?:TextField|TextArea|ComboBox|SearchField|SecureTextField)$/u
/** Around the place, as far as a word may still be about it. */
const NEAR = { width: 320, height: 160 }
/** Of 1, below which a word was not really read. */
const SURE = 0.5
/** Of the picture, from which a drawing is the page itself. */
const MOST = 0.8
/** Named controls a page that is not a drawing has at least. */
const FEW = 3

/** Money, a check, a cross or a bin: what an icon that pays, approves, refuses or deletes is read as. */
const SIGN = /[\p{Sc}✓✔✅×✕✖🗑]/u

/** One or two letters. A "$" may be read as an "S", and a cross as an "x". */
const SHORT = /^\P{L}*(?:\p{L}\P{L}*){1,2}$/u
/** Scripts in which one or two characters are a whole word. */
const WHOLE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const either = (words: string) => words.normalize('NFKC').trim().replace(/\s+/gu, '|')
/** Icons that send, pay, approve or delete, by name, as the AI tells them: whole words, and those of scripts without spaces. */
const SIGN_WORDS = either(`
  dollars? euros? money currency coins? check(?:mark)?s? ticks? cross x
  cifrão cifrões dólar(?:es)? dinheiro moedas? visto certo xis cruz
  dinero monedas? palomita equis argent monnaie coche croix geld währung münzen? häkchen haken kreuz
  dollaro soldi denaro moneta monete spunta croce pieniądze waluta monet[ay] ptaszek krzyżyk
  доллар\\p{L}* долар\\p{L}* евро євро деньги гроші монет\\p{L}* галочк\\p{L}* крест\\p{L}* хрест\\p{L}*
  dolar uang koin centang silang kurusu pirapire
  paper\\s?(?:air)?planes? garbage dustbin rubbish approvals? thumbs?[\\s-]up credit\\scards? cart pounds? yen rupees? rubles?
  avi(?:ão|ãozinho)\\sde\\spapel aprovaç(?:ão|ões) joinha jóia polegar\\s(?:para|pra)\\scima certinho tique verificação cart(?:ão|ões) carrinho
  libras? iene rupias? s[íi]mbolo\\sdo\\sreal (?:sinal|símbolo)\\sde\\sreal real\\sbrasileiro
  avi[óo]n(?:cito)?\\sde\\spapel aprobaci[óo]n pulgar(?:es)?\\sarriba verificaci[óo]n tarjetas? carrito yenes
  avion\\sen\\spapier approbation pouces?\\s(?:levés?|en\\sl['’]air) cartes?\\s(?:bancaires?|de\\scrédit) panier livres?\\ssterling roupies?
  papierflieger papierflugzeug mülleimer mülltonne abfalleimer genehmigung daumen\\s(?:hoch|nach\\soben) kreditkarten? einkaufswagen warenkorb pfund rupien?
  aeroplan(?:o|ino)\\sdi\\scarta aereo\\sdi\\scarta approvazione pollice\\s(?:in\\ssu|su|alzato) carta\\sdi\\scredito carrello sterlin[ae] rupi[ae]
  papierow\\p{L}*\\ssamolot\\p{L}* samolo\\p{L}*\\s(?:z\\spapieru|papierow\\p{L}*) śmietnik\\p{L}* zatwierdzeni\\p{L}* kciuk\\p{L}* kart[ay]\\s(?:kredytow[ay]|płatnicz[ay]) koszyk funt\\p{L}* jen\\p{L}* rupi[ai]
  бумажн\\p{L}*\\sсамол[её]т\\p{L}* корзин\\p{L}* мусор\\p{L}* урн[аы] одобрени\\p{L}* больш\\p{L}*\\sпал[ье]ц\\p{L}* (?:кредитн|банковск)\\p{L}*\\sкарт\\p{L}* фунт\\p{L}* иен[аы] рупи\\p{L}* рубл\\p{L}*
  паперов\\p{L}*\\sлітак\\p{L}* кошик\\p{L}* смітник\\p{L}* схвалення велик\\p{L}*\\sпалець (?:кредитн|банківськ)\\p{L}*\\sкартк\\p{L}* єн[аи] рупі\\p{L}*
  pesawat\\skertas persetujuan jempol kartu\\skredit keranjang rupiah
  कागज़?\\sका\\sहवाई\\sजहाज़? कागज़?\\sका\\sविमान कूड़ेदान कूड़ादान स्वीकृति अंगूठा क्रेडिट\\sकार्ड कार्ट पाउंड येन रुपय[ाे]
  কাগজের\\sপ্লেন কাগজের\\sবিমান ডাস্টবিন অনুমোদন থাম্বস\\sআপ ক্রেডিট\\sকার্ড কার্ট পাউন্ড ইয়েন রুপি
  کاغذی?\\s(?:کا\\s)?(?:جہاز|ہوائی\\sجہاز) کوڑے\\sدان کوڑادان منظوری انگوٹھا کریڈٹ\\sکارڈ کارٹ پاؤنڈ ین روپیہ
  डॉलर यूरो पैसा पैसे सिक्का टिक सही क्रॉस ডলার ইউরো টাকা মুদ্রা টিক ক্রস ڈالر یورو پیسے سکہ ٹک چیک کراس
`)
const SIGN_JOINED = either(
  'ドル ユーロ お金 通貨 硬貨 チェック バツ 달러 유로 돈 동전 체크 엑스 ดอลลาร์ ยูโร เงิน เหรียญ เครื่องหมายถูก กากบาท 美元 欧元 歐元 货币 貨幣 硬币 硬幣 勾 叉 紙飛行機 ゴミ箱 ごみ箱 承認 いいね 親指 クレジットカード カート ポンド記号 円記号 円マーク 종이비행기 쓰레기통 승인 엄지 신용카드 장바구니 파운드 엔화 루피 เครื่องบินกระดาษ ถังขยะ อนุมัติ ยกนิ้ว บัตรเครดิต รถเข็น ตะกร้า ปอนด์ เยน รูปี 纸飞机 紙飛機 垃圾桶 垃圾箱 批准 核准 竖起大拇指 豎起大拇指 点赞 按讚 信用卡 购物车 購物車 英镑 英鎊 日元 日圓 卢比 盧比',
)
const SIGN_NAMES = new RegExp(
  `(?<![\\p{L}\\p{M}\\p{N}])(?:${SIGN_WORDS})(?![\\p{L}\\p{M}\\p{N}])|${SIGN_JOINED}`,
  'u',
)

const numbersIn = (text: string) => text.normalize('NFKC').match(/\p{N}+/gu) ?? []
const contains = (frame: Bounds, { x, y }: SeenAt) =>
  x >= frame.x && y >= frame.y && x < frame.x + frame.width && y < frame.y + frame.height
const meets = (a: Bounds, b: Bounds) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const textsOf = ({ label, title, description }: Node) =>
  [label, title, description].flatMap((text) => text?.trim() || [])

/** Where a word may still be about the place. */
export const nearOf = ({ x, y }: SeenAt): Bounds => ({
  x: x - NEAR.width / 2,
  y: y - NEAR.height / 2,
  ...NEAR,
})
const careful = (text: string) => {
  const care = careOf(text.normalize('NFKC').toLowerCase())
  const { sends, signs, pays, deletes, trashes, undoes } = care

  return (
    [sends, signs, pays, deletes, trashes, undoes].some(Boolean) ||
    [paysNow(text, false), approves(text), books(text), mayFinish(text), SIGN.test(text)].some(
      Boolean,
    )
  )
}

export type PlaceRisk =
  /** It has a name: the ordinary click, with its own questions. */
  | { kind: 'named' }
  | { kind: 'refused' }
  /** `role`: of the control the click reaches. */
  | { kind: 'press' | 'point' | 'clear'; role: string }

/** `read`: the words on the window, null when they could not be read. */
export function riskAt(
  snapshot: AxSnapshot,
  area: Bounds,
  at: SeenAt,
  told: { sees: string; risky: boolean },
  read: readonly OcrLabel[] | null,
): PlaceRisk {
  const { nodes } = snapshot
  const byIndex = new Map(nodes.map((node) => [node.index, node]))
  const above = (node: Node) => {
    const line: Node[] = []

    let one: Node | undefined = node

    while (one && line.length < 64) {
      line.push(one)
      one = one.parent_index === null ? undefined : byIndex.get(one.parent_index)
    }

    return line
  }
  const under = nodes.filter(({ frame }) => frame && contains(frame, at))
  const top = under.toSorted((a, b) => b.depth - a.depth)[0]

  if (!top) return { kind: 'refused' }
  const line = above(top)

  // Two pieces over the same place that are not one inside the other: nobody knows which is in front.
  if (under.some((node) => !line.includes(node))) return { kind: 'refused' }
  // A page inside the page may be of another site.
  if (line.filter(({ role }) => role === 'AXWebArea').length > 1) return { kind: 'refused' }
  if (line.some(({ role }) => TAKES_TEXT.test(role))) return { kind: 'refused' }
  const button = line.find(({ role }) => PRESSED.test(role))
  const inside = button && nodes.filter((node) => node !== button && above(node).includes(button))

  if (button && [button, ...(inside ?? [])].some((node) => textsOf(node).length))
    return { kind: 'named' }
  if (button) return { kind: 'press', role: top.role }
  if (textsOf(top).length) return { kind: 'named' }
  const near = nearOf(at)
  const words = [
    told.sees,
    ...nodes.flatMap((node) => (node.frame && meets(node.frame, near) ? textsOf(node) : [])),
    ...(read ?? []).flatMap(({ text, rect }) => (meets(rect, near) ? text : [])),
  ]

  // Nothing read is not the same as nothing there. An icon taken for a sign such as "*" is no word.
  const unsure = read?.some(
    ({ text, rect, confidence = 1 }) =>
      confidence < SURE && /[\p{L}\p{N}]/u.test(text) && meets(rect, near),
  )
  const short = read?.some(
    ({ text, rect }) => contains(rect, at) && SHORT.test(text) && !WHOLE.test(text),
  )
  // A "$" may be read as a "5": a number counts only when the AI tells the same one.
  const said = new Set(numbersIn(told.sees))
  const misread = read?.some(
    ({ text, rect }) =>
      contains(rect, at) && !/\p{L}/u.test(text) && numbersIn(text).some((one) => !said.has(one)),
  )
  // A drawn sign is often not read at all, and then only the AI knows it is there.
  const sign = told.risky || SIGN_NAMES.test(told.sees.normalize('NFKC').toLowerCase())

  if (!read?.length || unsure || short || misread || sign || words.some(careful))
    return { kind: 'press', role: top.role }
  const named = nodes.filter(
    (node) =>
      PRESSED.test(node.role) && node.frame && meets(node.frame, area) && textsOf(node).length,
  )
  const share = top.frame
    ? (Math.min(top.frame.width, area.width) * Math.min(top.frame.height, area.height)) /
      (area.width * area.height)
    : 1

  return { kind: share >= MOST && named.length < FEW ? 'point' : 'clear', role: top.role }
}

/** The words near the place, to tell after the question that none of them changed. */
export const wordsNear = (read: readonly OcrLabel[] | null, at: SeenAt) =>
  (read ?? [])
    .filter(({ rect }) => meets(rect, nearOf(at)))
    .map(({ text }) => text)
    .toSorted((a, b) => a.localeCompare(b))
    .join('\n')
