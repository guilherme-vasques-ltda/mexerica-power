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

/**
 * To go on from what only tells something. A question may be about anything, and so may what has a
 * way out beside it, as "Your card will be charged", or what says nothing that was read.
 */
const goesOn = (name: string, says: readonly string[], beside: readonly string[]) =>
  GOES_ON.has(bareOf(name)) &&
  says.some((text) => text.trim()) &&
  !beside.some((other) => putsOff(other) || cancels(other)) &&
  !says.some((text) => /[?？؟]/u.test(text) || matters(text))

/** By the name of the button and by what its notice says, never by what the Bot says it does. */
export function onlyCloses(window: Pick<AxSnapshot, 'nodes' | 'cut'>, aim: Aim | null | undefined) {
  if (!aim || aim.ends || aim.charges || aim.unsaid || approves(aim.name)) return false
  const notice = window.cut ? null : noticeIn(window)

  if (!notice) return false
  const names = (buttons: boolean) =>
    notice.filter(({ role }) => (role === 'AXButton') === buttons).map(nameOf)

  return leaves(aim.name, names(false)) || goesOn(aim.name, names(false), names(true))
}
