import type { Locale } from '../../i18n/languages.ts'

// Live paused because macOS does not let Mexerica record the screen, in every app locale
// (English key). Live waits for the grant and goes on by itself once it is given.
// The pause it shares with the session comes back with it, and is said here too.
export const LIVE_SCREEN_PT_BR = {
  'Live paused: Screen Recording is off': 'Live pausado: Gravação de Tela desligada',
  'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
    'O macOS não deixa o Mexerica ver a tela. Ligue o Mexerica em Gravação de Tela.',
  'Live comes back on its own once you allow it.': 'O Live volta sozinho quando você permitir.',
  'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
    'O microfone e a tela voltam junto com o Skyberga. Encerre o Live para que fiquem desligados.',
  'The microphone comes back together with Skyberga. End Live to keep it off.':
    'O microfone volta junto com o Skyberga. Encerre o Live para que fique desligado.',
  'The screen comes back together with Skyberga. End Live to keep it off.':
    'A tela volta junto com o Skyberga. Encerre o Live para que fique desligada.',
  'Live comes back on its own when you leave here.': 'O Live volta sozinho quando você sair daqui.',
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
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'El micrófono y la pantalla vuelven junto con Skyberga. Termina Live para que sigan apagados.',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'El micrófono vuelve junto con Skyberga. Termina Live para que siga apagado.',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'La pantalla vuelve junto con Skyberga. Termina Live para que siga apagada.',
    'Live comes back on its own when you leave here.': 'Live vuelve solo cuando salgas de aquí.',
    'Open Screen Recording': 'Abrir Grabación de pantalla',
  },
  fr: {
    'Live paused: Screen Recording is off': 'Live en pause : Enregistrement de l’écran désactivé',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS ne laisse pas Mexerica voir l’écran. Activez Mexerica dans Enregistrement de l’écran.',
    'Live comes back on its own once you allow it.':
      'Live reprend tout seul dès que vous l’autorisez.',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Le micro et l’écran reviennent en même temps que Skyberga. Arrêtez Live pour qu’ils restent coupés.',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Le micro revient en même temps que Skyberga. Arrêtez Live pour qu’il reste coupé.',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'L’écran revient en même temps que Skyberga. Arrêtez Live pour qu’il reste coupé.',
    'Live comes back on its own when you leave here.':
      'Live reprend tout seul quand vous quittez cet endroit.',
    'Open Screen Recording': 'Ouvrir Enregistrement de l’écran',
  },
  'zh-TW': {
    'Live paused: Screen Recording is off': 'Live 已暫停：螢幕錄製已關閉',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS 不允許 Mexerica 查看螢幕。請在「螢幕錄製」中開啟 Mexerica。',
    'Live comes back on its own once you allow it.': '你允許後，Live 會自動繼續。',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Skyberga 繼續時，麥克風和螢幕也會一起恢復。若要保持關閉，請結束 Live。',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Skyberga 繼續時，麥克風也會一起恢復。若要保持關閉，請結束 Live。',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Skyberga 繼續時，螢幕也會一起恢復。若要保持關閉，請結束 Live。',
    'Live comes back on its own when you leave here.': '你離開這裡後，Live 會自動繼續。',
    'Open Screen Recording': '開啟螢幕錄製',
  },
  'zh-CN': {
    'Live paused: Screen Recording is off': 'Live 已暂停：屏幕录制已关闭',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS 不允许 Mexerica 查看屏幕。请在“屏幕录制”中打开 Mexerica。',
    'Live comes back on its own once you allow it.': '你允许后，Live 会自动继续。',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Skyberga 继续时，麦克风和屏幕也会一起恢复。若要保持关闭，请结束 Live。',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Skyberga 继续时，麦克风也会一起恢复。若要保持关闭，请结束 Live。',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Skyberga 继续时，屏幕也会一起恢复。若要保持关闭，请结束 Live。',
    'Live comes back on its own when you leave here.': '你离开这里后，Live 会自动继续。',
    'Open Screen Recording': '打开屏幕录制',
  },
  ja: {
    'Live paused: Screen Recording is off': 'Live を一時停止：画面収録がオフです',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS が Mexerica に画面を見ることを許可していません。「画面収録」で Mexerica をオンにしてください。',
    'Live comes back on its own once you allow it.': '許可すると Live は自動で再開します。',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Skyberga が再開すると、マイクと画面も再開します。オフのままにするには Live を終了してください。',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Skyberga が再開すると、マイクも再開します。オフのままにするには Live を終了してください。',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Skyberga が再開すると、画面も再開します。オフのままにするには Live を終了してください。',
    'Live comes back on its own when you leave here.': 'ここを離れると Live は自動で再開します。',
    'Open Screen Recording': '画面収録を開く',
  },
  ko: {
    'Live paused: Screen Recording is off': 'Live 일시 중지: 화면 기록이 꺼져 있음',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS가 Mexerica의 화면 보기를 허용하지 않습니다. 화면 기록에서 Mexerica를 켜 주세요.',
    'Live comes back on its own once you allow it.': '허용하면 Live가 자동으로 다시 시작됩니다.',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Skyberga가 다시 시작되면 마이크와 화면도 함께 켜집니다. 꺼 두려면 Live를 종료하세요.',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Skyberga가 다시 시작되면 마이크도 함께 켜집니다. 꺼 두려면 Live를 종료하세요.',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Skyberga가 다시 시작되면 화면도 함께 켜집니다. 꺼 두려면 Live를 종료하세요.',
    'Live comes back on its own when you leave here.':
      '여기에서 나가면 Live가 자동으로 다시 시작됩니다.',
    'Open Screen Recording': '화면 기록 열기',
  },
  th: {
    'Live paused: Screen Recording is off': 'Live หยุดชั่วคราว: การบันทึกหน้าจอปิดอยู่',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS ไม่อนุญาตให้ Mexerica เห็นหน้าจอ เปิด Mexerica ในการบันทึกหน้าจอ',
    'Live comes back on its own once you allow it.': 'Live จะกลับมาเองเมื่อคุณอนุญาต',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'ไมโครโฟนและหน้าจอจะกลับมาพร้อมกับ Skyberga หากต้องการให้ปิดไว้ ให้จบ Live',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'ไมโครโฟนจะกลับมาพร้อมกับ Skyberga หากต้องการให้ปิดไว้ ให้จบ Live',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'หน้าจอจะกลับมาพร้อมกับ Skyberga หากต้องการให้ปิดไว้ ให้จบ Live',
    'Live comes back on its own when you leave here.': 'Live จะกลับมาเองเมื่อคุณออกจากที่นี่',
    'Open Screen Recording': 'เปิดการบันทึกหน้าจอ',
  },
  id: {
    'Live paused: Screen Recording is off': 'Live dijeda: Perekaman Layar mati',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS tidak mengizinkan Mexerica melihat layar. Nyalakan Mexerica di Perekaman Layar.',
    'Live comes back on its own once you allow it.':
      'Live lanjut sendiri setelah kamu mengizinkannya.',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Mikrofon dan layar kembali bersama Skyberga. Akhiri Live agar keduanya tetap mati.',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Mikrofon kembali bersama Skyberga. Akhiri Live agar tetap mati.',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Layar kembali bersama Skyberga. Akhiri Live agar tetap mati.',
    'Live comes back on its own when you leave here.':
      'Live lanjut sendiri setelah kamu keluar dari sini.',
    'Open Screen Recording': 'Buka Perekaman Layar',
  },
  'es-AR': {
    'Live paused: Screen Recording is off': 'Live en pausa: Grabación de pantalla desactivada',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS no deja que Mexerica vea la pantalla. Activá Mexerica en Grabación de pantalla.',
    'Live comes back on its own once you allow it.': 'Live vuelve solo cuando lo permitas.',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'El micrófono y la pantalla vuelven junto con Skyberga. Terminá Live para que sigan apagados.',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'El micrófono vuelve junto con Skyberga. Terminá Live para que siga apagado.',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'La pantalla vuelve junto con Skyberga. Terminá Live para que siga apagada.',
    'Live comes back on its own when you leave here.': 'Live vuelve solo cuando salgas de acá.',
    'Open Screen Recording': 'Abrir Grabación de pantalla',
  },
  'pt-PT': {
    'Live paused: Screen Recording is off': 'Live em pausa: Gravação de ecrã desligada',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'O macOS não deixa o Mexerica ver o ecrã. Ative o Mexerica em Gravação de ecrã.',
    'Live comes back on its own once you allow it.': 'O Live volta sozinho quando o permitir.',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'O microfone e o ecrã voltam juntamente com o Skyberga. Termine o Live para que fiquem desligados.',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'O microfone volta juntamente com o Skyberga. Termine o Live para que fique desligado.',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'O ecrã volta juntamente com o Skyberga. Termine o Live para que fique desligado.',
    'Live comes back on its own when you leave here.': 'O Live volta sozinho quando saíres daqui.',
    'Open Screen Recording': 'Abrir Gravação de ecrã',
  },
  hi: {
    'Live paused: Screen Recording is off': 'Live रुका: स्क्रीन रिकॉर्डिंग बंद है',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS Mexerica को स्क्रीन देखने नहीं दे रहा। स्क्रीन रिकॉर्डिंग में Mexerica चालू करें।',
    'Live comes back on its own once you allow it.':
      'अनुमति देते ही Live अपने आप फिर शुरू हो जाएगा।',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Skyberga के साथ माइक्रोफ़ोन और स्क्रीन भी फिर चालू होंगे। इन्हें बंद रखने के लिए Live समाप्त करें।',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Skyberga के साथ माइक्रोफ़ोन भी फिर चालू होगा। इसे बंद रखने के लिए Live समाप्त करें।',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Skyberga के साथ स्क्रीन भी फिर चालू होगी। इसे बंद रखने के लिए Live समाप्त करें।',
    'Live comes back on its own when you leave here.':
      'यहाँ से बाहर जाते ही Live अपने आप फिर शुरू हो जाएगा।',
    'Open Screen Recording': 'स्क्रीन रिकॉर्डिंग खोलें',
  },
  it: {
    'Live paused: Screen Recording is off': 'Live in pausa: Registrazione schermo disattivata',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS non permette a Mexerica di vedere lo schermo. Attiva Mexerica in Registrazione schermo.',
    'Live comes back on its own once you allow it.': 'Live riprende da solo appena lo consenti.',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Il microfono e lo schermo tornano insieme a Skyberga. Termina Live per tenerli spenti.',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Il microfono torna insieme a Skyberga. Termina Live per tenerlo spento.',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Lo schermo torna insieme a Skyberga. Termina Live per tenerlo spento.',
    'Live comes back on its own when you leave here.': 'Live riprende da solo quando esci da qui.',
    'Open Screen Recording': 'Apri Registrazione schermo',
  },
  bn: {
    'Live paused: Screen Recording is off': 'Live থেমে আছে: স্ক্রিন রেকর্ডিং বন্ধ',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS Mexerica-কে স্ক্রিন দেখতে দিচ্ছে না। স্ক্রিন রেকর্ডিংয়ে Mexerica চালু করুন।',
    'Live comes back on its own once you allow it.': 'অনুমতি দিলেই Live নিজে থেকে আবার চালু হবে।',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Skyberga-র সঙ্গে মাইক্রোফোন আর স্ক্রিনও আবার চালু হবে। বন্ধ রাখতে Live শেষ করুন।',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Skyberga-র সঙ্গে মাইক্রোফোনও আবার চালু হবে। বন্ধ রাখতে Live শেষ করুন।',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Skyberga-র সঙ্গে স্ক্রিনও আবার চালু হবে। বন্ধ রাখতে Live শেষ করুন।',
    'Live comes back on its own when you leave here.':
      'আপনি এখান থেকে বেরিয়ে গেলে Live নিজে থেকেই আবার চালু হবে।',
    'Open Screen Recording': 'স্ক্রিন রেকর্ডিং খুলুন',
  },
  ru: {
    'Live paused: Screen Recording is off': 'Live на паузе: запись экрана выключена',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS не даёт Mexerica видеть экран. Включите Mexerica в разделе «Запись экрана».',
    'Live comes back on its own once you allow it.': 'Live продолжит сам, как только вы разрешите.',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Микрофон и экран вернутся вместе со Skyberga. Завершите Live, чтобы они остались выключенными.',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Микрофон вернётся вместе со Skyberga. Завершите Live, чтобы он остался выключенным.',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Экран вернётся вместе со Skyberga. Завершите Live, чтобы он остался выключенным.',
    'Live comes back on its own when you leave here.':
      'Live продолжится сам, когда вы уйдёте отсюда.',
    'Open Screen Recording': 'Открыть «Запись экрана»',
  },
  ur: {
    'Live paused: Screen Recording is off': 'Live رکا ہوا ہے: اسکرین ریکارڈنگ بند ہے',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS، Mexerica کو اسکرین دیکھنے نہیں دے رہا۔ اسکرین ریکارڈنگ میں Mexerica آن کریں۔',
    'Live comes back on its own once you allow it.':
      'اجازت دیتے ہی Live خود دوبارہ شروع ہو جائے گا۔',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Skyberga کے ساتھ مائیکروفون اور اسکرین بھی دوبارہ چالو ہوں گے۔ انہیں بند رکھنے کے لیے Live ختم کریں۔',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Skyberga کے ساتھ مائیکروفون بھی دوبارہ چالو ہوگا۔ اسے بند رکھنے کے لیے Live ختم کریں۔',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Skyberga کے ساتھ اسکرین بھی دوبارہ چالو ہوگی۔ اسے بند رکھنے کے لیے Live ختم کریں۔',
    'Live comes back on its own when you leave here.':
      'یہاں سے نکلتے ہی Live خود بخود دوبارہ شروع ہو جائے گا۔',
    'Open Screen Recording': 'اسکرین ریکارڈنگ کھولیں',
  },
  gn: {
    'Live paused: Screen Recording is off': 'Live opyta: Pantalla ñongatu ogue',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS ndohejái Mexerica ohecha pantalla. Emyandy Mexerica Pantalla ñongatúpe.',
    'Live comes back on its own once you allow it.': 'Live oho jey ijeheguiete erekomoneĩ vove.',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Mikrofóno ha pantálla oho jey Skyberga ndive. Emohu’ã Live opyta hag̃ua mboguepyre.',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Mikrofóno oho jey Skyberga ndive. Emohu’ã Live opyta hag̃ua mboguepyre.',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Pantálla oho jey Skyberga ndive. Emohu’ã Live opyta hag̃ua mboguepyre.',
    'Live comes back on its own when you leave here.':
      'Live oho jey ijeheguiete resẽ vove ko’águi.',
    'Open Screen Recording': 'Eipe’a Pantalla ñongatu',
  },
  de: {
    'Live paused: Screen Recording is off': 'Live pausiert: Bildschirmaufnahme ist aus',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS lässt Mexerica den Bildschirm nicht sehen. Schalte Mexerica unter Bildschirmaufnahme ein.',
    'Live comes back on its own once you allow it.':
      'Live geht von selbst weiter, sobald du es erlaubst.',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Mikrofon und Bildschirm gehen zusammen mit Skyberga wieder an. Beende Live, damit sie aus bleiben.',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Das Mikrofon geht zusammen mit Skyberga wieder an. Beende Live, damit es aus bleibt.',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Der Bildschirm geht zusammen mit Skyberga wieder an. Beende Live, damit er aus bleibt.',
    'Live comes back on its own when you leave here.':
      'Live geht von selbst weiter, sobald du hier rausgehst.',
    'Open Screen Recording': 'Bildschirmaufnahme öffnen',
  },
  pl: {
    'Live paused: Screen Recording is off': 'Live wstrzymany: nagrywanie ekranu wyłączone',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS nie pozwala Mexerica widzieć ekranu. Włącz Mexerica w Nagrywaniu ekranu.',
    'Live comes back on its own once you allow it.': 'Live wznowi się sam, gdy na to pozwolisz.',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Mikrofon i ekran wrócą razem ze Skybergą. Zakończ Live, aby pozostały wyłączone.',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Mikrofon wróci razem ze Skybergą. Zakończ Live, aby pozostał wyłączony.',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Ekran wróci razem ze Skybergą. Zakończ Live, aby pozostał wyłączony.',
    'Live comes back on its own when you leave here.': 'Live wznowi się sam, gdy stąd wyjdziesz.',
    'Open Screen Recording': 'Otwórz Nagrywanie ekranu',
  },
  uk: {
    'Live paused: Screen Recording is off': 'Live на паузі: запис екрана вимкнено',
    'macOS does not let Mexerica see the screen. Turn Mexerica on in Screen Recording.':
      'macOS не дає Mexerica бачити екран. Увімкніть Mexerica в розділі «Запис екрана».',
    'Live comes back on its own once you allow it.': 'Live продовжить сам, щойно ви дозволите.',
    'The microphone and the screen come back together with Skyberga. End Live to keep them off.':
      'Мікрофон і екран повернуться разом зі Skyberga. Завершіть Live, щоб вони залишилися вимкненими.',
    'The microphone comes back together with Skyberga. End Live to keep it off.':
      'Мікрофон повернеться разом зі Skyberga. Завершіть Live, щоб він залишився вимкненим.',
    'The screen comes back together with Skyberga. End Live to keep it off.':
      'Екран повернеться разом зі Skyberga. Завершіть Live, щоб він залишився вимкненим.',
    'Live comes back on its own when you leave here.':
      'Live продовжить сам, щойно ви вийдете звідси.',
    'Open Screen Recording': 'Відкрити «Запис екрана»',
  },
}
