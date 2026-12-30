// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the panel says about the answer to a request, in every app locale (English key).
import type { Locale } from '../../i18n/languages.ts'

export const REPLY_PT_BR = {
  'Sending the crop': 'Enviando o recorte',
  'I could not finish this request. Check the result before you ask again.':
    'Não consegui terminar este pedido. Confira o resultado antes de pedir de novo.',
  'Your next request starts when this one ends.': 'O seu próximo pedido começa quando este acabar.',
} as const

export type ReplyKey = keyof typeof REPLY_PT_BR

export const REPLY_LOCALES: Record<Exclude<Locale, 'en'>, Record<ReplyKey, string>> = {
  'pt-BR': REPLY_PT_BR,
  'pt-PT': {
    'Sending the crop': 'A enviar o recorte',
    'I could not finish this request. Check the result before you ask again.':
      'Não consegui terminar este pedido. Confirme o resultado antes de pedir novamente.',
    'Your next request starts when this one ends.':
      'O seu próximo pedido começa quando este acabar.',
  },
  es: {
    'Sending the crop': 'Enviando el recorte',
    'I could not finish this request. Check the result before you ask again.':
      'No pude terminar esta petición. Comprueba el resultado antes de volver a pedirla.',
    'Your next request starts when this one ends.':
      'Tu próxima petición empieza cuando termine esta.',
  },
  'es-AR': {
    'Sending the crop': 'Enviando el recorte',
    'I could not finish this request. Check the result before you ask again.':
      'No pude terminar este pedido. Revisá el resultado antes de volver a pedirlo.',
    'Your next request starts when this one ends.':
      'Tu próximo pedido empieza cuando termine este.',
  },
  fr: {
    'Sending the crop': 'Envoi de l’extrait',
    'I could not finish this request. Check the result before you ask again.':
      'Je n’ai pas pu terminer cette demande. Vérifiez le résultat avant de la refaire.',
    'Your next request starts when this one ends.':
      'Votre prochaine demande commencera quand celle-ci sera terminée.',
  },
  'zh-TW': {
    'Sending the crop': '正在傳送裁切的圖片',
    'I could not finish this request. Check the result before you ask again.':
      '我無法完成這項要求。再次提出前，請先檢查結果。',
    'Your next request starts when this one ends.': '這項要求結束後，就會開始您的下一項要求。',
  },
  'zh-CN': {
    'Sending the crop': '正在发送裁剪的图片',
    'I could not finish this request. Check the result before you ask again.':
      '我无法完成这项请求。再次提出前，请先检查结果。',
    'Your next request starts when this one ends.': '这项请求结束后，就会开始您的下一项请求。',
  },
  ja: {
    'Sending the crop': '切り抜きを送信中',
    'I could not finish this request. Check the result before you ask again.':
      'この依頼を最後まで行えませんでした。もう一度頼む前に結果を確認してください。',
    'Your next request starts when this one ends.': '次の依頼は、この依頼が終わると始まります。',
  },
  ko: {
    'Sending the crop': '잘라낸 이미지 보내는 중',
    'I could not finish this request. Check the result before you ask again.':
      '이 요청을 끝내지 못했습니다. 다시 요청하기 전에 결과를 확인하세요.',
    'Your next request starts when this one ends.': '이 요청이 끝나면 다음 요청이 시작됩니다.',
  },
  th: {
    'Sending the crop': 'กำลังส่งภาพที่ตัด',
    'I could not finish this request. Check the result before you ask again.':
      'ฉันทำคำขอนี้ไม่สำเร็จ ตรวจสอบผลลัพธ์ก่อนขออีกครั้ง',
    'Your next request starts when this one ends.': 'คำขอถัดไปจะเริ่มเมื่อคำขอนี้เสร็จ',
  },
  id: {
    'Sending the crop': 'Mengirim potongan gambar',
    'I could not finish this request. Check the result before you ask again.':
      'Saya tidak bisa menyelesaikan permintaan ini. Periksa hasilnya sebelum meminta lagi.',
    'Your next request starts when this one ends.':
      'Permintaan berikutnya dimulai setelah yang ini selesai.',
  },
  hi: {
    'Sending the crop': 'क्रॉप भेज रहे हैं',
    'I could not finish this request. Check the result before you ask again.':
      'मैं यह अनुरोध पूरा नहीं कर सका। दोबारा कहने से पहले नतीजा देख लें।',
    'Your next request starts when this one ends.':
      'यह अनुरोध पूरा होने पर आपका अगला अनुरोध शुरू होगा।',
  },
  it: {
    'Sending the crop': 'Invio del ritaglio',
    'I could not finish this request. Check the result before you ask again.':
      'Non sono riuscito a completare questa richiesta. Controlla il risultato prima di chiederla di nuovo.',
    'Your next request starts when this one ends.':
      'La tua prossima richiesta inizia quando finisce questa.',
  },
  bn: {
    'Sending the crop': 'ক্রপ পাঠানো হচ্ছে',
    'I could not finish this request. Check the result before you ask again.':
      'আমি এই অনুরোধটি শেষ করতে পারিনি। আবার বলার আগে ফলাফল দেখে নিন।',
    'Your next request starts when this one ends.': 'এটি শেষ হলে আপনার পরের অনুরোধ শুরু হবে।',
  },
  ru: {
    'Sending the crop': 'Отправка фрагмента',
    'I could not finish this request. Check the result before you ask again.':
      'Не удалось выполнить этот запрос до конца. Проверьте результат, прежде чем просить снова.',
    'Your next request starts when this one ends.':
      'Следующий запрос начнётся, когда закончится этот.',
  },
  ur: {
    'Sending the crop': 'کراپ بھیجا جا رہا ہے',
    'I could not finish this request. Check the result before you ask again.':
      'میں یہ درخواست مکمل نہیں کر سکا۔ دوبارہ کہنے سے پہلے نتیجہ دیکھ لیں۔',
    'Your next request starts when this one ends.':
      'یہ درخواست مکمل ہونے پر آپ کی اگلی درخواست شروع ہوگی۔',
  },
  gn: {
    'Sending the crop': 'Oñemondo hína pe ta’anga vore',
    'I could not finish this request. Check the result before you ask again.':
      'Ndaikatúi amohu’ã ko mba’ejerure. Ehecha mba’épa osẽ ejerure jey mboyve.',
    'Your next request starts when this one ends.': 'Nde mba’ejerure oúva oñepyrũta opávo ko’ãva.',
  },
  de: {
    'Sending the crop': 'Ausschnitt wird gesendet',
    'I could not finish this request. Check the result before you ask again.':
      'Ich konnte diese Anfrage nicht abschließen. Prüfen Sie das Ergebnis, bevor Sie erneut fragen.',
    'Your next request starts when this one ends.':
      'Ihre nächste Anfrage beginnt, wenn diese beendet ist.',
  },
  pl: {
    'Sending the crop': 'Wysyłanie wycinka',
    'I could not finish this request. Check the result before you ask again.':
      'Nie udało mi się dokończyć tej prośby. Sprawdź wynik, zanim poprosisz ponownie.',
    'Your next request starts when this one ends.':
      'Następna prośba zacznie się, gdy ta się skończy.',
  },
  uk: {
    'Sending the crop': 'Надсилання фрагмента',
    'I could not finish this request. Check the result before you ask again.':
      'Не вдалося виконати цей запит до кінця. Перевірте результат, перш ніж просити знову.',
    'Your next request starts when this one ends.':
      'Наступний запит почнеться, коли завершиться цей.',
  },
}
