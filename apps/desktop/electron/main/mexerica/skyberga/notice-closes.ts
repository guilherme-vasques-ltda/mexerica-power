// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A button that put its own notice away did its job, and nothing else is left to see of it. That is
// enough only for one that does nothing else, by its whole name and by what the notice says.
import { approves } from '../../../../shared/mexerica/skyberga-saved/approves.ts'
import { books } from './booking-labels.ts'
import { careOf } from './careful-labels.ts'
import { amountsIn } from './amount.ts'
import { bareOf } from './form-buttons.ts'
import { noticeIn } from './notice-deletes.ts'
import { putsOff } from './notice-labels.ts'
import { paysNow } from './pay-labels.ts'
import { nameOf } from './beside.ts'

import type { Aim } from './aim.ts'
import type { AxSnapshot } from './ax-resolver.ts'

const list = (names: string) =>
  new Set(
    names
      .normalize('NFKC')
      .split('|')
      .map((name) => name.trim()),
  )
const CANCELS = list(`
  cancel | cancelar | annuler | annulla | abbrechen | anuluj | отмена | отменить | скасувати | batal | batalkan
  | キャンセル | 취소 | 取消 | ยกเลิก | रद्द करें | বাতিল | বাতিল করুন | منسوخ کریں
`)
const GOES_ON = list(`
  ok | okay | continue | next | done | continuar | próximo | seguinte | avançar | concluído | siguiente | listo
  | continuer | suivant | terminé | continua | avanti | fine | fortfahren | weiter | fertig | kontynuuj | dalej | gotowe
  | ок | продолжить | далее | готово | продовжити | далі | oke | lanjutkan | berikutnya | selesai
  | 続ける | 続行 | 次へ | 完了 | 계속 | 다음 | 완료 | 확인 | 继续 | 下一步 | 完成 | 好 | 确定 | 繼續 | 確定
  | ดำเนินการต่อ | ถัดไป | เสร็จสิ้น | ตกลง | जारी रखें | अगला | ठीक है | চালিয়ে যান | পরবর্তী | ঠিক আছে
  | جاری رکھیں | اگلا | ٹھیک ہے
`)

/** The other ways of not going on, which beside an "OK" leave something to decide. */
const TURNS_BACK = list(`
  no | back | go back | skip | decline | reject | deny | don t allow | keep editing
  | não | voltar | pular | saltar | ignorar | recusar | rejeitar | não permitir | continuar editando | continuar a editar
  | atrás | volver | omitir | rechazar | no permitir | seguir editando
  | non | retour | passer | refuser | ne pas autoriser | continuer la modification
  | indietro | salta | rifiuta | non consentire | continua a modificare
  | nein | zurück | überspringen | ablehnen | nicht erlauben | nicht zulassen | weiter bearbeiten
  | nie | wstecz | wróć | pomiń | odrzuć | nie pozwalaj | nie zezwalaj
  | нет | назад | пропустить | отклонить | не разрешать | запретить | ні | пропустити | відхилити | не дозволяти
  | tidak | kembali | lewati | tolak | jangan izinkan | nahániri
  | いいえ | 戻る | スキップ | 拒否 | 許可しない | 아니요 | 아니오 | 뒤로 | 건너뛰기 | 거부 | 허용 안 함 | 허용 안함
  | 否 | 不 | 返回 | 跳过 | 拒绝 | 不允许 | 跳過 | 拒絕 | 不允許
  | ไม่ | ไม่ใช่ | กลับ | ย้อนกลับ | ข้าม | ปฏิเสธ | ไม่อนุญาต
  | नहीं | वापस | वापस जाएँ | छोड़ें | अस्वीकार करें | अनुमति न दें
  | না | ফিরে যান | এড়িয়ে যান | প্রত্যাখ্যান করুন | অনুমতি দেবেন না
  | نہیں | واپس | واپس جائیں | چھوڑیں | مسترد کریں | اجازت نہ دیں
`)

/** Whether a text speaks of something the person answers for. */
function matters(text: string) {
  const { sends, signs, pays, deletes, trashes } = careOf(text.normalize('NFKC').toLowerCase())

  return (
    sends ||
    signs ||
    pays ||
    deletes ||
    trashes ||
    paysNow(text, false) ||
    books(text) ||
    approves(text) ||
    amountsIn(text).length > 0
  )
}

const cancels = (name: string) => CANCELS.has(bareOf(name))

/**
 * To leave things as they are. "Cancel" is that only where nothing is there to be cancelled, in any
 * form of the word: "Anuluj" and "Anulować", "Abbrechen" and "Abbruch".
 */
const leaves = (name: string, says: readonly string[]) =>
  putsOff(name) ||
  (cancels(name) && !says.some((text) => bareOf(text).includes(bareOf(name).slice(0, 4))))

const wayOut = (name: string) => putsOff(name) || cancels(name) || TURNS_BACK.has(bareOf(name))

/** To go on from what only tells something: a question may be about anything. */
const goesOn = (name: string, says: readonly string[]) =>
  GOES_ON.has(bareOf(name)) && !says.some((text) => /[?？؟]/u.test(text) || matters(text))

/**
 * Whether a notice only tells something, and leaves nothing to decide. One with a way out beside the
 * button does, as "Your card will be charged", and one that was read with no text may.
 */
function onlyTells(notice: readonly AxSnapshot['nodes'][number][]) {
  const pressed = new Set<number | null>()

  for (const { index, parent_index, role } of notice)
    if (role === 'AXButton' || role === 'AXLink' || pressed.has(parent_index)) pressed.add(index)

  return (
    !notice.some((one) => pressed.has(one.index) && wayOut(nameOf(one))) &&
    notice.some(
      (one) => one.role === 'AXStaticText' && !pressed.has(one.index) && nameOf(one).trim(),
    )
  )
}

/** By the name of the button and by what its notice says, never by what the Bot says it does. */
export function onlyCloses(window: Pick<AxSnapshot, 'nodes' | 'cut'>, aim: Aim | null | undefined) {
  if (!aim || aim.ends || aim.charges || aim.unsaid || approves(aim.name)) return false
  const notice = window.cut ? null : noticeIn(window)

  if (!notice) return false
  const says = notice.filter(({ role }) => role !== 'AXButton').map(nameOf)

  return leaves(aim.name, says) || (goesOn(aim.name, says) && onlyTells(notice))
}
