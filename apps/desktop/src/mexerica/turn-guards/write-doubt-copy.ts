import { locale } from '../../i18n'

import type { Locale } from '../../i18n'

const words: Record<Locale, string> = {
  en: 'Authorization required — a previous attempt to run this tool was interrupted with an uncertain outcome. Confirm whether you want to run it again once.',
  'pt-BR':
    'Autorização necessária — uma tentativa anterior desta ferramenta foi interrompida com resultado incerto. Confirme se deseja executá-la novamente uma vez.',
  es: 'Autorización requerida — un intento anterior de esta herramienta se interrumpió con resultado incierto. Confirma si quieres ejecutarla de nuevo una vez.',
  fr: 'Autorisation requise — une tentative précédente de cet outil a été interrompue avec un résultat incertain. Confirmez si vous souhaitez l’exécuter à nouveau une fois.',
  id: 'Otorisasi diperlukan — percobaan alat ini sebelumnya terganggu dengan hasil yang tidak pasti. Konfirmasi jika ingin menjalankannya lagi sekali.',
  ja: '承認が必要です — 前回の実行が中断され、結果が確定していません。もう一度だけ実行するか確認してください。',
  ko: '승인이 필요합니다 — 이전 도구 실행이 중단되어 결과를 확인할 수 없습니다. 한 번만 다시 실행할지 확인하세요.',
  th: 'ต้องได้รับการอนุญาต — การทำงานก่อนหน้าของเครื่องมือนี้ถูกขัดจังหวะโดยไม่ทราบผลลัพธ์ โปรดยืนยันหากต้องการรันซ้ำอีกครั้ง',
  'zh-CN': '需要授权 — 此工具的上一次调用在结果未明时中断。请确认是否仅再执行一次。',
  'zh-TW': '需要授權 — 此工具的上一次呼叫在結果未明時中斷。請確認是否僅再執行一次。',
}

export const writeDoubtApprovalCopy = (targetLocale: Locale = locale) =>
  words[targetLocale] ?? words.en
