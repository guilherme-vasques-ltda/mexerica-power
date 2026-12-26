import type { Locale } from '../../i18n/languages.ts'

// What Live and the Act mode do on their own, in every app locale (English key).
export const LIVE_ACT_PT_BR = {
  'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
    'Desligado, o Skyberga só mostra. Ligado, as sessões começam em Agir, e você pode trocar para Mostre-me ou Segundo plano.',
} as const

export type LiveActKey = keyof typeof LIVE_ACT_PT_BR

export const LIVE_ACT_LOCALES: Record<Exclude<Locale, 'en'>, Record<LiveActKey, string>> = {
  'pt-BR': LIVE_ACT_PT_BR,
  es: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Apagado, Skyberga solo muestra. Encendido, las sesiones empiezan en Actuar y puedes cambiar a Muéstrame o Segundo plano.',
  },
  fr: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Désactivé, Skyberga montre seulement. Activé, les sessions commencent en Agir, et vous pouvez passer à Montrer ou Arrière-plan.',
  },
  'zh-TW': {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      '關閉時，Skyberga 只會指出。開啟時，工作階段從「執行」開始，你可以切換到「引導」或「背景」。',
  },
  'zh-CN': {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      '关闭时，Skyberga 只会指出。开启时，会话从“执行”开始，你可以切换到“指引”或“后台”。',
  },
  ja: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'オフのとき、Skyberga は示すだけです。オンのとき、セッションは「実行」で始まり、「ガイド」や「バックグラウンド」に切り替えられます。',
  },
  ko: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      '끄면 Skyberga는 보여 주기만 합니다. 켜면 세션이 실행으로 시작하고, 안내나 백그라운드로 바꿀 수 있습니다.',
  },
  th: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'เมื่อปิด Skyberga จะแค่ชี้ให้ดู เมื่อเปิด เซสชันจะเริ่มที่ลงมือทำ และคุณสลับเป็นแสดงให้ดูหรือเบื้องหลังได้',
  },
  id: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Mati, Skyberga hanya menunjukkan. Nyala, sesi dimulai di Bertindak, dan Anda bisa beralih ke Tunjukkan atau Latar belakang.',
  },
  'es-AR': {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Apagado, Skyberga solo muestra. Encendido, las sesiones empiezan en Actuar y podés cambiar a Mostrame o Segundo plano.',
  },
  'pt-PT': {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Desativado, o Skyberga apenas mostra. Ativado, as sessões começam em Agir e pode mudar para Mostrar-me ou Segundo plano.',
  },
  hi: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'बंद होने पर, Skyberga केवल दिखाता है। चालू होने पर, सत्र काम करें में शुरू होते हैं और आप दिखाएँ या बैकग्राउंड पर बदल सकते हैं।',
  },
  it: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Disattivato, Skyberga mostra soltanto. Attivato, le sessioni iniziano in Agisci e puoi passare a Mostrami o In background.',
  },
  bn: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'বন্ধ থাকলে Skyberga শুধু দেখায়। চালু থাকলে সেশন কাজ করুন মোডে শুরু হয় এবং আপনি আমাকে দেখান বা ব্যাকগ্রাউন্ডে যেতে পারেন।',
  },
  ru: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Когда выключено, Skyberga только показывает. Когда включено, сессии начинаются в режиме «Действовать», и можно переключиться на «Покажи мне» или «В фоне».',
  },
  ur: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'بند ہونے پر Skyberga صرف دکھاتا ہے۔ آن ہونے پر سیشن عمل کریں میں شروع ہوتے ہیں اور آپ دکھائیں یا پس منظر پر بدل سکتے ہیں۔',
  },
  gn: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Ogue ramo, Skyberga ohechaukánte. Omyendy ramo, ñemongeta oñepyrũ Ejapo-pe ha ikatu emoambue Ehechauka térã Segundo plano-pe.',
  },
  de: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Aus: Skyberga zeigt nur. Ein: Sitzungen starten in Handeln, und du kannst zu Zeig mir oder Hintergrund wechseln.',
  },
  pl: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Wyłączone: Skyberga tylko pokazuje. Włączone: sesje zaczynają się w trybie Działaj i możesz przełączyć na Pokaż mi lub W tle.',
  },
  uk: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Коли вимкнено, Skyberga лише показує. Коли ввімкнено, сесії починаються в режимі «Діяти», і ви можете перемкнутися на «Покажи мені» або «У фоні».',
  },
}
