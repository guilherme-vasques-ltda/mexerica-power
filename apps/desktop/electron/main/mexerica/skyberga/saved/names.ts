// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a saved request may be called. Its name is a command of its own, so it is never a word that
// already is one, in any language of the app.
import { NAME_MAX } from '../../../../../shared/mexerica/skyberga-saved/types.ts'
import { asksAgain } from '../again.ts'
import { answerOf } from '../answer-words.ts'
import { parseInstantCommand } from '../instant.ts'
import { parseLocalVoiceControl } from '../voice/control.ts'

import { fold } from './fold.ts'
import { ERASE, SAVE, WHEN } from './phrase-tables.ts'
import { OPENS_FIRST, OPENS_LAST } from './open-words.ts'
import { holdsSecret } from './secrets.ts'

import type { NameProblem } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

const COMMANDS = new Set(
  `
  stop|pause|continue|resume|go on|cancel|undo|redo|back|go back|again|repeat|clear|close|quit|exit|enter|delete|save|skyberga|berga
  pare|para|parar|pausa|pausar|continua|continuar|continue|cancela|cancelar|desfaz|desfazer|refazer|volta|voltar|de novo|repete|repetir|limpa|limpar|fecha|fechar|sair|apaga|apagar|salva|salvar
  detente|deten|para ya|sigue|seguir|deshacer|deshaz|volver|atras|otra vez|cerrar|cierra|salir|borrar|borra|guardar|guarda|pausar
  arrete|arreter|stoppe|reprends|reprendre|annuler|annule|retablir|retour|encore|repete|efface|effacer|ferme|fermer|quitter|enregistrer|enregistre
  ferma|fermati|fermare|riprendi|riprendere|annulla|annullare|indietro|ancora|di nuovo|ripeti|pulisci|cancella|chiudi|esci|salva
  stopp|halt|anhalten|weiter|fortsetzen|abbrechen|ruckgangig|zuruck|nochmal|noch einmal|wiederholen|loschen|leeren|schliessen|beenden|speichern
  zatrzymaj|wstrzymaj|pauza|kontynuuj|dalej|anuluj|cofnij|wstecz|jeszcze raz|powtorz|wyczysc|zamknij|usun|zapisz|przestan
  стоп|остановись|остановить|пауза|продолжи|продолжай|продолжить|отмена|отмени|отменить|назад|еще раз|ещё раз|повтори|повторить|очисти|очистить|закрой|закрыть|удали|удалить|сохрани|сохранить
  зупинись|зупинити|стій|продовжуй|продовжити|скасуй|скасувати|ще раз|повтори|повторити|очисти|очистити|закрий|закрити|видали|видалити|збережи|зберегти
  berhenti|jeda|lanjut|lanjutkan|batal|batalkan|urungkan|kembali|lagi|ulangi|bersihkan|tutup|keluar|hapus|simpan|stop dulu
  止まって|止めて|ストップ|停止|一時停止|続けて|続ける|再開|キャンセル|取り消し|元に戻す|戻る|戻って|もう一度|もう一回|繰り返し|消去|クリア|閉じる|閉じて|削除|保存
  멈춰|정지|중지|일시정지|일시 정지|그만|계속|계속해|취소|되돌리기|실행 취소|뒤로|다시|한 번 더|반복|지우기|지워|닫기|닫아|삭제|저장
  停|停下|停止|暂停|暫停|继续|繼續|取消|撤销|撤銷|復原|返回|后退|後退|再来一次|再來一次|再一次|重复|重複|清除|清空|关闭|關閉|退出|删除|刪除|保存|儲存
  หยุด|พัก|หยุดชั่วคราว|ทำต่อ|ต่อ|ยกเลิก|เลิกทำ|กลับ|ย้อนกลับ|อีกครั้ง|ทำซ้ำ|ล้าง|ปิด|ออก|ลบ|บันทึก
  रुको|रोको|रोकें|रुकें|जारी रखो|जारी रखें|रद्द करो|रद्द करें|वापस|पूर्ववत करें|फिर से|दोबारा|दोहराओ|साफ करो|साफ़ करें|बंद करो|बंद करें|हटाओ|हटाएँ|सहेजें|सेव करो
  থামো|থামুন|বিরতি|চালিয়ে যাও|চালিয়ে যান|বাতিল|বাতিল করো|ফিরে যাও|পূর্বাবস্থা|আবার|আরেকবার|পুনরাবৃত্তি|মুছে ফেলো|মুছুন|বন্ধ করো|বন্ধ করুন|সংরক্ষণ করুন|সেভ করো
  رکو|روکو|رکیں|وقفہ|جاری رکھو|جاری رکھیں|منسوخ|منسوخ کریں|واپس|دوبارہ|پھر سے|دہراؤ|صاف کرو|صاف کریں|بند کرو|بند کریں|حذف کریں|مٹا دو|محفوظ کریں
  epyta|eku'e jey|ejoko|eheja|ejapo jey|jey|emboty|embogue|enongatu|eho tenondere|ejevy
`
    .split(/[|\n]/u)
    .flatMap((word) => fold(word) || []),
)

const edges = /^[\p{P}\p{S}\s]+|(?<![\p{P}\p{S}\s])[\p{P}\p{S}\s]+$/gu
// eslint-disable-next-line sonarjs/super-linear-regex -- A name or a sentence of at most 1000 characters.
const polite = /^(?:por favor|please|pfv)[\s,]+|[\s,]+(?:por favor|please|pfv|obrigad[oa])$/giu

/** The name as it is kept, with the case and the accents the person gave it. */
export const cleanName = (said: string) =>
  said
    .normalize('NFC')
    .replace(edges, '')
    .replace(polite, '')
    .replace(edges, '')
    .replace(/\s+/gu, ' ')

/** Two names are the same when only case, accents or the punctuation around them tell them apart. */
export const nameKey = (said: string) => fold(cleanName(said))

const opens = (name: string) => OPENS_FIRST.test(name) || OPENS_LAST.test(name)

export function nameProblem(said: string): NameProblem | null {
  const name = cleanName(said)
  const key = fold(name)

  if (!key || name.length > NAME_MAX || /\p{Cc}/u.test(name)) return 'invalid'
  if (holdsSecret(name) || /^\p{Nd}{3,}$/u.test(name)) return 'secret'
  if (
    COMMANDS.has(key) ||
    opens(key) ||
    asksAgain(name) ||
    parseLocalVoiceControl(name) ||
    parseInstantCommand(name) ||
    (['send', 'delete', 'pay'] as const).some((kind) => answerOf(name, kind)) ||
    [...SAVE, ...WHEN, ...ERASE].some((phrase) => phrase.test(key))
  )
    return 'command'

  return null
}
