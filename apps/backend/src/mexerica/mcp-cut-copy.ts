import type { SupportedLanguage } from './error-copy'

/** What a person reads when a connected app's answer was cut before its end. */
export const CUT_ANSWER: Record<SupportedLanguage, string> = {
  en: 'The answer from this app came incomplete. It is not known whether the action was done, and it was not repeated. Check the result before trying again.',
  'pt-BR':
    'A resposta deste app veio incompleta. Não dá para saber se a ação foi feita, e ela não foi repetida. Confira o resultado antes de tentar novamente.',
  'pt-PT':
    'A resposta desta app veio incompleta. Não é possível saber se a ação foi feita, e não foi repetida. Verifique o resultado antes de tentar novamente.',
  es: 'La respuesta de esta app llegó incompleta. No se sabe si la acción se hizo, y no se repitió. Comprueba el resultado antes de volver a intentarlo.',
  'es-AR':
    'La respuesta de esta app llegó incompleta. No se sabe si la acción se hizo, y no se repitió. Revisá el resultado antes de volver a intentarlo.',
  fr: 'La réponse de cette application est arrivée incomplète. Impossible de savoir si l’action a été effectuée, et elle n’a pas été répétée. Vérifiez le résultat avant de réessayer.',
  it: 'La risposta di questa app è arrivata incompleta. Non si sa se l’azione è stata eseguita, e non è stata ripetuta. Controlla il risultato prima di riprovare.',
  de: 'Die Antwort dieser App kam unvollständig an. Es ist nicht bekannt, ob die Aktion ausgeführt wurde, und sie wurde nicht wiederholt. Prüf das Ergebnis, bevor du es erneut versuchst.',
  pl: 'Odpowiedź tej aplikacji dotarła niepełna. Nie wiadomo, czy czynność została wykonana, i nie została powtórzona. Sprawdź wynik, zanim spróbujesz ponownie.',
  ru: 'Ответ этого приложения пришёл не полностью. Неизвестно, выполнено ли действие, и оно не повторялось. Проверь результат, прежде чем повторять.',
  uk: 'Відповідь цього застосунку надійшла неповною. Невідомо, чи виконано дію, і її не повторювали. Перевір результат, перш ніж повторювати.',
  hi: 'इस ऐप का जवाब अधूरा आया। पता नहीं कि काम हुआ या नहीं, और उसे दोहराया नहीं गया। दोबारा कोशिश करने से पहले नतीजा देख लें।',
  bn: 'এই অ্যাপের উত্তর অসম্পূর্ণ এসেছে। কাজটি হয়েছে কিনা জানা যায় না, এবং এটি আবার চালানো হয়নি। আবার চেষ্টা করার আগে ফলাফল দেখে নিন।',
  ur: 'اس ایپ کا جواب ادھورا آیا۔ معلوم نہیں کہ عمل ہوا یا نہیں، اور اسے دہرایا نہیں گیا۔ دوبارہ کوشش سے پہلے نتیجہ دیکھ لیں۔',
  gn: 'Ko app ñe’ẽmbohovái oguahẽ inkompletoha. Ndojekuaái ojejapópa pe tembiapo, ha noñembojapo jeýi. Ehechajey osẽva eha’ã jey mboyve.',
  id: 'Jawaban dari aplikasi ini datang tidak lengkap. Tidak diketahui apakah tindakan sudah dilakukan, dan tindakan tidak diulang. Periksa hasilnya sebelum mencoba lagi.',
  ja: 'このアプリの応答は途中で途切れました。操作が実行されたかどうかは分からず、再実行もしていません。再試行する前に結果を確認してください。',
  ko: '이 앱의 응답이 불완전하게 도착했습니다. 작업이 실행되었는지 알 수 없으며 다시 실행하지 않았습니다. 다시 시도하기 전에 결과를 확인하세요.',
  th: 'คำตอบจากแอปนี้มาไม่ครบ ไม่ทราบว่าทำรายการแล้วหรือไม่ และระบบไม่ได้ทำซ้ำ ตรวจสอบผลก่อนลองอีกครั้ง',
  'zh-Hans': '此应用的回复不完整。无法确定操作是否已执行，系统也没有重复执行。重试前请检查结果。',
  'zh-Hant':
    '此應用程式的回覆不完整。無法確定操作是否已執行，系統也沒有重複執行。重試前請檢查結果。',
}

/** What the Agent reads next to it. */
export const CUT_GUIDANCE =
  'The answer was cut off before its end, so it is incomplete and was discarded. If this call writes or sends anything, it may or may not have happened: do not repeat it, check the result or ask the person first.'
