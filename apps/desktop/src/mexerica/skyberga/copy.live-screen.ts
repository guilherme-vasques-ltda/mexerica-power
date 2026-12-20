import type { Locale } from '../../i18n/languages.ts'

// Live paused because macOS does not let Mexerica record the screen, in every app locale
// (English key). Live waits for the grant and goes on by itself once it is given.
export const LIVE_SCREEN_PT_BR = {
  'Live paused: Screen Recording is off': 'Live pausado: Gravação de Tela desligada',
  'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
    'O macOS não deixa o Mexerica ver a tela. Ligue o Mexerica em Gravação de Tela.',
  'Live comes back on its own once you allow it.': 'O Live volta sozinho quando você permitir.',
  'Open Screen Recording': 'Abrir Gravação de Tela',
} as const

export type LiveScreenKey = keyof typeof LIVE_SCREEN_PT_BR

export const LIVE_SCREEN_LOCALES: Record<Exclude<Locale, 'en'>, Record<LiveScreenKey, string>> = {
  'pt-BR': LIVE_SCREEN_PT_BR,
  es: {
    'Live paused: Screen Recording is off': 'Live en pausa: Grabación de pantalla desactivada',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS no deja que Mexerica vea la pantalla. Activa Mexerica en Grabación de pantalla.',
    'Live comes back on its own once you allow it.': 'Live vuelve solo cuando lo permitas.',
    'Open Screen Recording': 'Abrir Grabación de pantalla',
  },
  fr: {
    'Live paused: Screen Recording is off': 'Live en pause : Enregistrement de l’écran désactivé',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS ne laisse pas Mexerica voir l’écran. Activez Mexerica dans Enregistrement de l’écran.',
    'Live comes back on its own once you allow it.':
      'Live reprend tout seul dès que vous l’autorisez.',
    'Open Screen Recording': 'Ouvrir Enregistrement de l’écran',
  },
  'zh-TW': {
    'Live paused: Screen Recording is off': 'Live 已暫停：螢幕錄製已關閉',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS 不允許 Mexerica 查看螢幕。請在「螢幕錄製」中開啟 Mexerica。',
    'Live comes back on its own once you allow it.': '你允許後，Live 會自動繼續。',
    'Open Screen Recording': '開啟螢幕錄製',
  },
  'zh-CN': {
    'Live paused: Screen Recording is off': 'Live 已暂停：屏幕录制已关闭',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS 不允许 Mexerica 查看屏幕。请在“屏幕录制”中打开 Mexerica。',
    'Live comes back on its own once you allow it.': '你允许后，Live 会自动继续。',
    'Open Screen Recording': '打开屏幕录制',
  },
  ja: {
    'Live paused: Screen Recording is off': 'Live を一時停止：画面収録がオフです',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS が Mexerica に画面を見ることを許可していません。「画面収録」で Mexerica をオンにしてください。',
    'Live comes back on its own once you allow it.': '許可すると Live は自動で再開します。',
    'Open Screen Recording': '画面収録を開く',
  },
  ko: {
    'Live paused: Screen Recording is off': 'Live 일시 중지: 화면 기록이 꺼져 있음',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS가 Mexerica의 화면 보기를 허용하지 않습니다. 화면 기록에서 Mexerica를 켜 주세요.',
    'Live comes back on its own once you allow it.': '허용하면 Live가 자동으로 다시 시작됩니다.',
    'Open Screen Recording': '화면 기록 열기',
  },
  th: {
    'Live paused: Screen Recording is off': 'Live หยุดชั่วคราว: การบันทึกหน้าจอปิดอยู่',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS ไม่อนุญาตให้ Mexerica เห็นหน้าจอ เปิด Mexerica ในการบันทึกหน้าจอ',
    'Live comes back on its own once you allow it.': 'Live จะกลับมาเองเมื่อคุณอนุญาต',
    'Open Screen Recording': 'เปิดการบันทึกหน้าจอ',
  },
  id: {
    'Live paused: Screen Recording is off': 'Live dijeda: Perekaman Layar mati',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS tidak mengizinkan Mexerica melihat layar. Nyalakan Mexerica di Perekaman Layar.',
    'Live comes back on its own once you allow it.':
      'Live lanjut sendiri setelah kamu mengizinkannya.',
    'Open Screen Recording': 'Buka Perekaman Layar',
  },
  'es-AR': {
    'Live paused: Screen Recording is off': 'Live en pausa: Grabación de pantalla desactivada',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS no deja que Mexerica vea la pantalla. Activá Mexerica en Grabación de pantalla.',
    'Live comes back on its own once you allow it.': 'Live vuelve solo cuando lo permitas.',
    'Open Screen Recording': 'Abrir Grabación de pantalla',
  },
  'pt-PT': {
    'Live paused: Screen Recording is off': 'Live em pausa: Gravação de ecrã desligada',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'O macOS não deixa o Mexerica ver o ecrã. Ative o Mexerica em Gravação de ecrã.',
    'Live comes back on its own once you allow it.': 'O Live volta sozinho quando o permitir.',
    'Open Screen Recording': 'Abrir Gravação de ecrã',
  },
  hi: {
    'Live paused: Screen Recording is off': 'Live रुका: स्क्रीन रिकॉर्डिंग बंद है',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS Mexerica को स्क्रीन देखने नहीं दे रहा। स्क्रीन रिकॉर्डिंग में Mexerica चालू करें।',
    'Live comes back on its own once you allow it.':
      'अनुमति देते ही Live अपने आप फिर शुरू हो जाएगा।',
    'Open Screen Recording': 'स्क्रीन रिकॉर्डिंग खोलें',
  },
  it: {
    'Live paused: Screen Recording is off': 'Live in pausa: Registrazione schermo disattivata',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS non permette a Mexerica di vedere lo schermo. Attiva Mexerica in Registrazione schermo.',
    'Live comes back on its own once you allow it.': 'Live riprende da solo appena lo consenti.',
    'Open Screen Recording': 'Apri Registrazione schermo',
  },
  bn: {
    'Live paused: Screen Recording is off': 'Live থেমে আছে: স্ক্রিন রেকর্ডিং বন্ধ',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS Mexerica-কে স্ক্রিন দেখতে দিচ্ছে না। স্ক্রিন রেকর্ডিংয়ে Mexerica চালু করুন।',
    'Live comes back on its own once you allow it.': 'অনুমতি দিলেই Live নিজে থেকে আবার চালু হবে।',
    'Open Screen Recording': 'স্ক্রিন রেকর্ডিং খুলুন',
  },
  ru: {
    'Live paused: Screen Recording is off': 'Live на паузе: запись экрана выключена',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS не даёт Mexerica видеть экран. Включите Mexerica в разделе «Запись экрана».',
    'Live comes back on its own once you allow it.': 'Live продолжит сам, как только вы разрешите.',
    'Open Screen Recording': 'Открыть «Запись экрана»',
  },
  ur: {
    'Live paused: Screen Recording is off': 'Live رکا ہوا ہے: اسکرین ریکارڈنگ بند ہے',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS، Mexerica کو اسکرین دیکھنے نہیں دے رہا۔ اسکرین ریکارڈنگ میں Mexerica آن کریں۔',
    'Live comes back on its own once you allow it.':
      'اجازت دیتے ہی Live خود دوبارہ شروع ہو جائے گا۔',
    'Open Screen Recording': 'اسکرین ریکارڈنگ کھولیں',
  },
  gn: {
    'Live paused: Screen Recording is off': 'Live opyta: Pantalla ñongatu ogue',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS ndohejái Mexerica ohecha pantalla. Emyandy Mexerica Pantalla ñongatúpe.',
    'Live comes back on its own once you allow it.': 'Live oho jey ijeheguiete erekomoneĩ vove.',
    'Open Screen Recording': 'Eipe’a Pantalla ñongatu',
  },
  de: {
    'Live paused: Screen Recording is off': 'Live pausiert: Bildschirmaufnahme ist aus',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS lässt Mexerica den Bildschirm nicht sehen. Schalte Mexerica unter Bildschirmaufnahme ein.',
    'Live comes back on its own once you allow it.':
      'Live geht von selbst weiter, sobald du es erlaubst.',
    'Open Screen Recording': 'Bildschirmaufnahme öffnen',
  },
  pl: {
    'Live paused: Screen Recording is off': 'Live wstrzymany: nagrywanie ekranu wyłączone',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS nie pozwala Mexerica widzieć ekranu. Włącz Mexerica w Nagrywaniu ekranu.',
    'Live comes back on its own once you allow it.': 'Live wznowi się sam, gdy na to pozwolisz.',
    'Open Screen Recording': 'Otwórz Nagrywanie ekranu',
  },
  uk: {
    'Live paused: Screen Recording is off': 'Live на паузі: запис екрана вимкнено',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS не дає Mexerica бачити екран. Увімкніть Mexerica в розділі «Запис екрана».',
    'Live comes back on its own once you allow it.': 'Live продовжить сам, щойно ви дозволите.',
    'Open Screen Recording': 'Відкрити «Запис екрана»',
  },
}
