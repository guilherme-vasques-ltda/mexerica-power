// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Locale } from '../../i18n/languages.ts'

export const RESULT_PT_BR = {
  'The reply was lost, so I checked the record without repeating anything.':
    'A resposta se perdeu e conferi o registro sem repetir nada.',
  'Your original request is still running.': 'Continuo no pedido original, sem recomeçar.',
  'I couldn’t confirm what happened. I won’t repeat the steps.':
    'Não consegui confirmar o que aconteceu. Não vou repetir.',
  'The screen changed|stepResult': 'A tela mudou',
  'The chat marked the message as sent': 'Aparece como enviada na conversa',
  'The app confirmed the save': 'O app confirmou o salvamento',
  'Not confirmed': 'Sem confirmação',
  'Not done': 'Não executei esta etapa',
  'You cancelled': 'Você cancelou',
  'Not done: notice unavailable': 'Não fiz: o aviso estava indisponível',
} as const

export const RESULT_LOCALES: Record<
  Exclude<Locale, 'en'>,
  Record<keyof typeof RESULT_PT_BR, string>
> = {
  'pt-BR': RESULT_PT_BR,
  es: {
    'The reply was lost, so I checked the record without repeating anything.':
      'Se perdió la respuesta y revisé el registro sin repetir nada.',
    'Your original request is still running.': 'Sigo con tu solicitud sin reiniciarla.',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'No pude confirmar qué pasó. No repetiré los pasos.',
    'The screen changed|stepResult': 'La pantalla cambió',
    'The chat marked the message as sent': 'El chat muestra el mensaje como enviado',
    'The app confirmed the save': 'La aplicación confirmó que se guardaron los cambios',
    'Not confirmed': 'Sin confirmar',
    'Not done': 'No lo hice',
    'You cancelled': 'Lo cancelaste',
    'Not done: notice unavailable': 'No lo hice porque no apareció el aviso',
  },
  fr: {
    'The reply was lost, so I checked the record without repeating anything.':
      'La réponse s’est perdue. J’ai vérifié le journal sans rien refaire.',
    'Your original request is still running.': 'Je poursuis votre demande sans la relancer.',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'Je n’ai pas pu confirmer ce qui s’est passé. Je ne referai pas ces étapes.',
    'The screen changed|stepResult': 'L’écran a changé',
    'The chat marked the message as sent': 'Le message apparaît comme envoyé dans la conversation',
    'The app confirmed the save': 'L’application a confirmé l’enregistrement',
    'Not confirmed': 'Sans confirmation',
    'Not done': 'Non effectué',
    'You cancelled': 'Vous avez annulé',
    'Not done: notice unavailable': 'Non effectué, car l’avis ne s’est pas affiché',
  },
  id: {
    'The reply was lost, so I checked the record without repeating anything.':
      'Balasan hilang, jadi saya memeriksa catatan tanpa mengulangi apa pun.',
    'Your original request is still running.':
      'Permintaan awal Anda masih diproses tanpa dimulai ulang.',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'Saya tidak bisa memastikan apa yang terjadi. Saya tidak akan mengulangi langkahnya.',
    'The screen changed|stepResult': 'Tampilan layar berubah',
    'The chat marked the message as sent': 'Pesan ditandai sebagai terkirim di percakapan',
    'The app confirmed the save': 'Aplikasi mengonfirmasi perubahan tersimpan',
    'Not confirmed': 'Belum terkonfirmasi',
    'Not done': 'Tidak saya lakukan',
    'You cancelled': 'Anda membatalkannya',
    'Not done: notice unavailable': 'Tidak saya lakukan karena pemberitahuan tidak muncul',
  },
  ja: {
    'The reply was lost, so I checked the record without repeating anything.':
      '応答が届かなかったため、操作を繰り返さずに記録を確認しました。',
    'Your original request is still running.': '最初の依頼をそのまま進めています。',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      '結果を確認できませんでした。操作は繰り返しません。',
    'The screen changed|stepResult': '画面に変化がありました',
    'The chat marked the message as sent': 'チャットでメッセージが送信済みと表示されました',
    'The app confirmed the save': 'アプリで保存を確認しました',
    'Not confirmed': '確認できませんでした',
    'Not done': '実行していません',
    'You cancelled': 'あなたがキャンセルしました',
    'Not done: notice unavailable': '通知が表示されなかったため、実行していません',
  },
  ko: {
    'The reply was lost, so I checked the record without repeating anything.':
      '응답이 도착하지 않아 작업을 반복하지 않고 기록을 확인했어요.',
    'Your original request is still running.': '처음 요청이 진행 중이에요. 다시 시작하지 않았어요.',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      '어떻게 됐는지 확인할 수 없어요. 같은 작업을 반복하지 않을게요.',
    'The screen changed|stepResult': '화면이 바뀌었어요',
    'The chat marked the message as sent': '대화에 메시지가 전송된 것으로 표시돼요',
    'The app confirmed the save': '앱에서 저장을 확인했어요',
    'Not confirmed': '확인되지 않았어요',
    'Not done': '실행하지 않았어요',
    'You cancelled': '직접 취소하셨어요',
    'Not done: notice unavailable': '알림이 표시되지 않아 실행하지 않았어요',
  },
  th: {
    'The reply was lost, so I checked the record without repeating anything.':
      'ไม่ได้รับคำตอบ ฉันจึงตรวจสอบบันทึกโดยไม่ทำอะไรซ้ำ',
    'Your original request is still running.': 'ฉันยังทำตามคำขอเดิมอยู่ ไม่ได้เริ่มใหม่',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'ฉันยืนยันไม่ได้ว่าเกิดอะไรขึ้น และจะไม่ทำขั้นตอนเดิมซ้ำ',
    'The screen changed|stepResult': 'หน้าจอเปลี่ยนไป',
    'The chat marked the message as sent': 'แชตแสดงว่าส่งข้อความแล้ว',
    'The app confirmed the save': 'แอปยืนยันว่าบันทึกแล้ว',
    'Not confirmed': 'ยังยืนยันไม่ได้',
    'Not done': 'ไม่ได้ทำ',
    'You cancelled': 'คุณยกเลิก',
    'Not done: notice unavailable': 'ไม่ได้ทำเพราะไม่เห็นการแจ้งเตือน',
  },
  'zh-CN': {
    'The reply was lost, so I checked the record without repeating anything.':
      '没有收到回复，我查看了记录，没有重复任何操作。',
    'Your original request is still running.': '原来的请求仍在进行中，没有重新开始。',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      '我无法确认发生了什么，不会重复操作。',
    'The screen changed|stepResult': '屏幕内容有变化',
    'The chat marked the message as sent': '聊天中显示消息已发送',
    'The app confirmed the save': '应用已确认保存',
    'Not confirmed': '未能确认',
    'Not done': '未执行',
    'You cancelled': '你取消了操作',
    'Not done: notice unavailable': '未显示提示，因此没有执行',
  },
  'zh-TW': {
    'The reply was lost, so I checked the record without repeating anything.':
      '沒有收到回覆，我查看了紀錄，沒有重複任何操作。',
    'Your original request is still running.': '原本的要求仍在處理中，沒有重新開始。',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      '我無法確認發生了什麼事，不會重複操作。',
    'The screen changed|stepResult': '畫面有變化',
    'The chat marked the message as sent': '對話中顯示訊息已傳送',
    'The app confirmed the save': '應用程式已確認儲存',
    'Not confirmed': '無法確認',
    'Not done': '未執行',
    'You cancelled': '你取消了操作',
    'Not done: notice unavailable': '因為沒有顯示提示，所以未執行',
  },
  hi: {
    'The reply was lost, so I checked the record without repeating anything.':
      'जवाब नहीं मिला, इसलिए मैंने बिना कोई काम दोहराए रिकॉर्ड जाँचा।',
    'Your original request is still running.':
      'आपके मूल अनुरोध पर काम जारी है। मैंने इसे दोबारा शुरू नहीं किया।',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'क्या हुआ, इसकी पुष्टि नहीं हो सकी। मैं चरण नहीं दोहराऊँगा।',
    'The screen changed|stepResult': 'स्क्रीन बदली',
    'The chat marked the message as sent': 'चैट में संदेश भेजा गया दिखता है',
    'The app confirmed the save': 'ऐप ने बदलाव सहेजे जाने की पुष्टि की',
    'Not confirmed': 'पुष्टि नहीं हुई',
    'Not done': 'नहीं किया',
    'You cancelled': 'आपने रद्द किया',
    'Not done: notice unavailable': 'सूचना नहीं दिखी, इसलिए नहीं किया',
  },
  'pt-PT': {
    'The reply was lost, so I checked the record without repeating anything.':
      'A resposta perdeu-se e consultei o registo sem repetir nada.',
    'Your original request is still running.': 'O pedido inicial continua em curso, sem recomeçar.',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'Não consegui confirmar o que aconteceu. Não vou repetir os passos.',
    'The screen changed|stepResult': 'O ecrã mudou',
    'The chat marked the message as sent': 'A mensagem aparece como enviada na conversa',
    'The app confirmed the save': 'A aplicação confirmou que guardou as alterações',
    'Not confirmed': 'Sem confirmação',
    'Not done': 'Não executei',
    'You cancelled': 'Cancelou esta ação',
    'Not done: notice unavailable': 'Não executei porque o aviso não apareceu',
  },
  it: {
    'The reply was lost, so I checked the record without repeating anything.':
      'La risposta è andata persa e ho controllato il registro senza ripetere nulla.',
    'Your original request is still running.':
      'La richiesta iniziale è ancora in corso. Non ho ricominciato da capo.',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'Non ho potuto confermare cosa sia successo. Non ripeterò i passaggi.',
    'The screen changed|stepResult': 'La schermata è cambiata',
    'The chat marked the message as sent': 'Nella chat il messaggio risulta inviato',
    'The app confirmed the save': 'L’app ha confermato il salvataggio',
    'Not confirmed': 'Senza conferma',
    'Not done': 'Non eseguito',
    'You cancelled': 'Hai annullato',
    'Not done: notice unavailable': 'Non eseguito perché non è apparso l’avviso',
  },
  bn: {
    'The reply was lost, so I checked the record without repeating anything.':
      'উত্তর আসেনি, তাই কোনো কাজ আবার না করে রেকর্ড দেখেছি।',
    'Your original request is still running.':
      'আপনার প্রথম অনুরোধের কাজ চলছে। নতুন করে শুরু করিনি।',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'কী হয়েছে তা নিশ্চিত করতে পারিনি। ধাপগুলো আবার করব না।',
    'The screen changed|stepResult': 'স্ক্রিনে পরিবর্তন দেখা গেছে',
    'The chat marked the message as sent': 'চ্যাটে বার্তাটি পাঠানো হয়েছে বলে দেখাচ্ছে',
    'The app confirmed the save': 'অ্যাপটি সংরক্ষণের বিষয়টি নিশ্চিত করেছে',
    'Not confirmed': 'নিশ্চিত নয়',
    'Not done': 'করিনি',
    'You cancelled': 'আপনি বাতিল করেছেন',
    'Not done: notice unavailable': 'বিজ্ঞপ্তি দেখা যায়নি, তাই করিনি',
  },
  ru: {
    'The reply was lost, so I checked the record without repeating anything.':
      'Ответ не дошёл. Я проверил запись, не повторяя действий.',
    'Your original request is still running.':
      'Исходный запрос ещё выполняется. Я не запускал его заново.',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'Не удалось подтвердить, что произошло. Я не буду повторять действия.',
    'The screen changed|stepResult': 'Экран изменился',
    'The chat marked the message as sent': 'В чате сообщение отмечено как отправленное',
    'The app confirmed the save': 'Приложение подтвердило сохранение',
    'Not confirmed': 'Нет подтверждения',
    'Not done': 'Не выполнено',
    'You cancelled': 'Вы отменили действие',
    'Not done: notice unavailable': 'Действие не выполнено: уведомление не появилось',
  },
  ur: {
    'The reply was lost, so I checked the record without repeating anything.':
      'جواب نہیں ملا، اس لیے میں نے کوئی عمل دہرائے بغیر ریکارڈ دیکھا۔',
    'Your original request is still running.':
      'آپ کی پہلی درخواست پر کام جاری ہے۔ میں نے اسے دوبارہ شروع نہیں کیا۔',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'میں تصدیق نہیں کر سکا کہ کیا ہوا۔ یہ مراحل نہیں دہراؤں گا۔',
    'The screen changed|stepResult': 'اسکرین پر تبدیلی آئی',
    'The chat marked the message as sent': 'گفتگو میں پیغام بھیجا ہوا دکھائی دیتا ہے',
    'The app confirmed the save': 'ایپ نے محفوظ ہونے کی تصدیق کی',
    'Not confirmed': 'تصدیق نہیں ہوئی',
    'Not done': 'نہیں کیا',
    'You cancelled': 'آپ نے منسوخ کیا',
    'Not done: notice unavailable': 'اطلاع نظر نہیں آئی، اس لیے نہیں کیا',
  },
  gn: {
    'The reply was lost, so I checked the record without repeating anything.':
      'Mbohovái nog̃uahẽi ha ahecha pe jehai ajapo jeyʼỹre mbaʼeve.',
    'Your original request is still running.': 'Asegi pe rejerure vaʼekuére, añepyrũ jeyʼỹre.',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'Ndaikatúi aikuaa porã mbaʼépa oiko. Ndajapomoʼãi jey.',
    'The screen changed|stepResult': 'Pe jehechaha oñemoambue',
    'The chat marked the message as sent': 'Ñomongetápe ojehecha pe marandu oñemondóma hague',
    'The app confirmed the save': 'Pe tembiporu omoneĩ oñeñongatu hague',
    'Not confirmed': 'Ndaikatúi amoañete',
    'Not done': 'Ndajapói',
    'You cancelled': 'Nde reheja rei',
    'Not done: notice unavailable': 'Ndajapói ndojehechái rupi pe momarandu',
  },
  'es-AR': {
    'The reply was lost, so I checked the record without repeating anything.':
      'Se perdió la respuesta y revisé el registro sin repetir nada.',
    'Your original request is still running.': 'Sigo con tu pedido original, sin empezar de nuevo.',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'No pude confirmar qué pasó. No voy a repetir los pasos.',
    'The screen changed|stepResult': 'Cambió la pantalla',
    'The chat marked the message as sent': 'En el chat el mensaje figura como enviado',
    'The app confirmed the save': 'La aplicación confirmó que guardó los cambios',
    'Not confirmed': 'Sin confirmar',
    'Not done': 'No lo hice',
    'You cancelled': 'Lo cancelaste',
    'Not done: notice unavailable': 'No lo hice porque no apareció el aviso',
  },
  de: {
    'The reply was lost, so I checked the record without repeating anything.':
      'Die Antwort ging verloren. Ich habe den Verlauf geprüft, ohne etwas zu wiederholen.',
    'Your original request is still running.': 'Deine ursprüngliche Anfrage läuft weiter.',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'Ich konnte nicht feststellen, was passiert ist. Ich wiederhole die Schritte nicht.',
    'The screen changed|stepResult': 'Die Bildschirmanzeige hat sich geändert',
    'The chat marked the message as sent': 'Im Chat ist die Nachricht als gesendet markiert',
    'The app confirmed the save': 'Die App hat das Speichern bestätigt',
    'Not confirmed': 'Nicht bestätigt',
    'Not done': 'Nicht ausgeführt',
    'You cancelled': 'Du hast abgebrochen',
    'Not done: notice unavailable': 'Nicht ausgeführt, weil der Hinweis nicht erschien',
  },
  pl: {
    'The reply was lost, so I checked the record without repeating anything.':
      'Odpowiedź nie dotarła. Sprawdziłem zapis bez powtarzania czynności.',
    'Your original request is still running.':
      'Pierwotne zlecenie nadal trwa. Nie uruchomiłem go ponownie.',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'Nie udało mi się potwierdzić, co się stało. Nie powtórzę tych kroków.',
    'The screen changed|stepResult': 'Ekran się zmienił',
    'The chat marked the message as sent': 'W rozmowie wiadomość jest oznaczona jako wysłana',
    'The app confirmed the save': 'Aplikacja potwierdziła zapis',
    'Not confirmed': 'Brak potwierdzenia',
    'Not done': 'Nie wykonano',
    'You cancelled': 'Anulowano na Twoje polecenie',
    'Not done: notice unavailable': 'Nie wykonano, bo nie pojawiło się powiadomienie',
  },
  uk: {
    'The reply was lost, so I checked the record without repeating anything.':
      'Відповідь не надійшла. Я перевірив запис, не повторюючи дій.',
    'Your original request is still running.':
      'Початковий запит ще виконується. Я не запускав його знову.',
    'I couldn’t confirm what happened. I won’t repeat the steps.':
      'Не вдалося підтвердити, що сталося. Я не повторюватиму кроки.',
    'The screen changed|stepResult': 'Екран змінився',
    'The chat marked the message as sent': 'У чаті повідомлення позначено як надіслане',
    'The app confirmed the save': 'Застосунок підтвердив збереження',
    'Not confirmed': 'Немає підтвердження',
    'Not done': 'Не виконано',
    'You cancelled': 'Ви скасували дію',
    'Not done: notice unavailable': 'Дію не виконано, бо сповіщення не з’явилося',
  },
}
