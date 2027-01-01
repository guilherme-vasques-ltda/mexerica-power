import type { SupportedLanguage } from '../error-copy'

/** The card's question when a payment leaves different from the one the person approved. */
export const CHANGED: Record<SupportedLanguage, string> = {
  en: 'This request changed after your OK. Pay with these details?',
  'pt-BR': 'O pedido mudou depois do seu OK. Pagar com estes dados?',
  'pt-PT': 'O pedido mudou depois do seu OK. Pagar com estes dados?',
  es: 'La solicitud cambió después de tu OK. ¿Pagar con estos datos?',
  'es-AR': 'El pedido cambió después de tu OK. ¿Pagar con estos datos?',
  fr: 'La demande a changé après votre accord. Payer avec ces informations ?',
  it: 'La richiesta è cambiata dopo il tuo OK. Pagare con questi dati?',
  de: 'Die Anfrage hat sich nach deinem OK geändert. Mit diesen Angaben zahlen?',
  pl: 'Prośba zmieniła się po Twojej zgodzie. Zapłacić z tymi danymi?',
  ru: 'Запрос изменился после вашего согласия. Заплатить с этими данными?',
  uk: 'Запит змінився після вашої згоди. Заплатити з цими даними?',
  hi: 'आपकी मंज़ूरी के बाद यह अनुरोध बदल गया। इन्हीं जानकारियों से भुगतान करें?',
  bn: 'আপনার সম্মতির পরে অনুরোধটি বদলেছে। এই তথ্য দিয়ে পেমেন্ট করবেন?',
  ur: 'آپ کی منظوری کے بعد یہ درخواست بدل گئی۔ انہی تفصیلات سے ادائیگی کریں؟',
  gn: 'Pe mba’ejerure iñambue nde OK rire. Ojehepyme’ẽ ko’ã dato reheve?',
  id: 'Permintaan ini berubah setelah Anda setujui. Bayar dengan data ini?',
  ja: '承認した後で依頼の内容が変わりました。この内容で支払いますか？',
  ko: '승인한 뒤에 요청 내용이 바뀌었습니다. 이 내용으로 결제할까요?',
  th: 'คำขอนี้เปลี่ยนไปหลังจากที่คุณอนุมัติ ชำระด้วยข้อมูลนี้ไหม',
  'zh-Hans': '此请求在您同意后发生了变化。要按这些信息付款吗？',
  'zh-Hant': '此請求在您同意後有所變更。要依這些資訊付款嗎？',
}
