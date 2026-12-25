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
      'Apagado, Skyberga solo muestra. Encendido, las sesiones empiezan en Act y puedes cambiar a Show me o Background.',
  },
  fr: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Désactivé, Skyberga montre seulement. Activé, les sessions commencent en Act, et vous pouvez passer à Show me ou Background.',
  },
  'zh-TW': {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      '關閉時，Skyberga 只會指出。開啟時，工作階段從 Act 開始，你可以切換到 Show me 或 Background。',
  },
  'zh-CN': {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      '关闭时，Skyberga 只会指出。开启时，会话从 Act 开始，你可以切换到 Show me 或 Background。',
  },
  ja: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'オフのとき、Skyberga は示すだけです。オンのとき、セッションは Act で始まり、Show me や Background に切り替えられます。',
  },
  ko: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      '끄면 Skyberga는 보여 주기만 합니다. 켜면 세션이 Act로 시작하고, Show me나 Background로 바꿀 수 있습니다.',
  },
  th: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'เมื่อปิด Skyberga จะแค่ชี้ให้ดู เมื่อเปิด เซสชันจะเริ่มที่ Act และคุณสลับเป็น Show me หรือ Background ได้',
  },
  id: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Mati, Skyberga hanya menunjukkan. Nyala, sesi dimulai di Act, dan Anda bisa beralih ke Show me atau Background.',
  },
  'es-AR': {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Apagado, Skyberga solo muestra. Encendido, las sesiones empiezan en Act y podés cambiar a Show me o Background.',
  },
  'pt-PT': {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Desativado, o Skyberga apenas mostra. Ativado, as sessões começam em Act e pode mudar para Show me ou Background.',
  },
  hi: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'बंद होने पर, Skyberga केवल दिखाता है। चालू होने पर, सत्र Act में शुरू होते हैं और आप Show me या Background पर बदल सकते हैं।',
  },
  it: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Disattivato, Skyberga mostra soltanto. Attivato, le sessioni iniziano in Act e puoi passare a Show me o Background.',
  },
  bn: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'বন্ধ থাকলে Skyberga শুধু দেখায়। চালু থাকলে সেশন Act-এ শুরু হয় এবং আপনি Show me বা Background-এ যেতে পারেন।',
  },
  ru: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Когда выключено, Skyberga только показывает. Когда включено, сессии начинаются в Act, и можно переключиться на Show me или Background.',
  },
  ur: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'بند ہونے پر Skyberga صرف دکھاتا ہے۔ آن ہونے پر سیشن Act میں شروع ہوتے ہیں اور آپ Show me یا Background پر بدل سکتے ہیں۔',
  },
  gn: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Ogue ramo, Skyberga ohechaukánte. Omyendy ramo, ñemongeta oñepyrũ Act-pe ha ikatu emoambue Show me térã Background-pe.',
  },
  de: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Aus: Skyberga zeigt nur. Ein: Sitzungen starten in Act, und du kannst zu Show me oder Background wechseln.',
  },
  pl: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Wyłączone: Skyberga tylko pokazuje. Włączone: sesje zaczynają się w trybie Act i możesz przełączyć na Show me lub Background.',
  },
  uk: {
    'Off, Skyberga only shows. On, sessions start in Act, and you can switch to Show me or Background.':
      'Коли вимкнено, Skyberga лише показує. Коли ввімкнено, сесії починаються в Act, і ви можете перемкнутися на Show me або Background.',
  },
}
