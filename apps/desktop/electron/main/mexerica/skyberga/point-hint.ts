// The words beside the pointer while the person points: what to do and how to leave. They stop
// coming once the gesture worked a few times.
import { readFileSync, writeFileSync } from 'node:fs'

import type { activeLocaleCode } from '../../i18n.ts'

type Locale = ReturnType<typeof activeLocaleCode>

const HINT: Record<Locale, string> = {
  en: 'Click or drag · Esc leaves',
  'pt-BR': 'Clique ou arraste · Esc sai',
  'pt-PT': 'Clique ou arraste · Esc sai',
  es: 'Haz clic o arrastra · Esc sale',
  'es-AR': 'Hacé clic o arrastrá · Esc sale',
  fr: 'Cliquez ou faites glisser · Échap pour quitter',
  it: 'Fai clic o trascina · Esc per uscire',
  de: 'Klicken oder ziehen · Esc beendet',
  pl: 'Kliknij lub przeciągnij · Esc kończy',
  ru: 'Нажмите или обведите · Esc — выход',
  uk: 'Клацніть або обведіть · Esc — вихід',
  'zh-CN': '点击或拖选 · Esc 退出',
  'zh-TW': '點按或拖選 · Esc 離開',
  ja: 'クリックまたはドラッグ · Esc で終了',
  ko: '클릭하거나 드래그 · Esc로 나가기',
  th: 'คลิกหรือลาก · Esc เพื่อออก',
  id: 'Klik atau seret · Esc untuk keluar',
  hi: 'क्लिक करें या खींचें · Esc से बाहर',
  bn: 'ক্লিক করুন বা টানুন · Esc চাপলে বেরিয়ে যাবে',
  ur: 'کلک کریں یا گھسیٹیں · Esc سے باہر',
  gn: 'Eklikea térã embotyryry · Esc osẽ hag̃ua',
}

/** After this many times that worked, the person knows it. */
export const HINT_TIMES = 3

export function createPointHint(file: string, locale: () => Locale) {
  function worked(): number {
    try {
      return Number(readFileSync(file, 'utf8')) || 0
    } catch {
      return 0
    }
  }

  return {
    text: () => (worked() < HINT_TIMES ? HINT[locale()] : null),
    learned: () => {
      const times = worked()

      if (times < HINT_TIMES) writeFileSync(file, String(times + 1), { mode: 0o600 })
    },
  }
}
