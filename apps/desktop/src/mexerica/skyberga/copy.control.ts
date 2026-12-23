// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Locale } from '../../i18n/languages.ts'

// How the person pauses and ends the work, in every app locale (English key).
export const CONTROL_PT_BR = {
  'Pause everything': 'Pausar tudo',
  'Esc twice pauses. Stop ends it.': 'Esc duas vezes pausa. Parar encerra.',
  'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
    'O mouse e o teclado continuam com você. Esc duas vezes pausa. Parar encerra.',
  'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
    'Esc interrompe a fala. Esc duas vezes pausa. Parar encerra.',
  'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
    'No modo Segundo plano o Skyberga age na janela que você escolheu, sem mexer no seu mouse nem tomar o seu teclado. Você pode continuar trabalhando em outro lugar. Esc duas vezes pausa. Parar encerra.',
  'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
    'No modo Agir o Skyberga move o mouse e digita por você. Mexer o seu mouse não o interrompe. Esc duas vezes pausa. Parar encerra.',
  'I do not know whether the request arrived. If Live was on, end it with Stop.':
    'Não sei se o pedido chegou. Se o Live estava ligado, encerre com Parar.',
} as const

export type ControlKey = keyof typeof CONTROL_PT_BR

export const CONTROL_LOCALES: Record<Exclude<Locale, 'en'>, Record<ControlKey, string>> = {
  'pt-BR': CONTROL_PT_BR,
  'pt-PT': {
    'Pause everything': 'Pausar tudo',
    'Esc twice pauses. Stop ends it.': 'Esc duas vezes pausa. Parar termina.',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'O rato e o teclado continuam consigo. Esc duas vezes pausa. Parar termina.',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc interrompe a fala. Esc duas vezes pausa. Parar termina.',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'No modo Background, o Skyberga age na janela que escolheu, sem mexer no seu rato nem ocupar o seu teclado. Pode continuar a trabalhar noutro lado. Esc duas vezes pausa. Parar termina.',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'No modo Act, o Skyberga move o rato e escreve por si. Mexer no seu rato não o interrompe. Esc duas vezes pausa. Parar termina.',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'Não sei se o pedido chegou. Se o Live estava ligado, termine com Parar.',
  },
  es: {
    'Pause everything': 'Pausar todo',
    'Esc twice pauses. Stop ends it.': 'Esc dos veces pausa. Parar termina.',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'El ratón y el teclado siguen siendo tuyos. Esc dos veces pausa. Parar termina.',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc interrumpe la voz. Esc dos veces pausa. Parar termina.',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'En el modo Background, Skyberga actúa en la ventana que elegiste, sin mover tu ratón ni ocupar tu teclado. Puedes seguir trabajando en otra parte. Esc dos veces pausa. Parar termina.',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'En el modo Act, Skyberga mueve el ratón y escribe por ti. Mover tu ratón no lo detiene. Esc dos veces pausa. Parar termina.',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'No sé si llegó la solicitud. Si Live estaba activo, termínalo con Parar.',
  },
  'es-AR': {
    'Pause everything': 'Pausar todo',
    'Esc twice pauses. Stop ends it.': 'Esc dos veces pausa. Parar termina.',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'El mouse y el teclado siguen siendo tuyos. Esc dos veces pausa. Parar termina.',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc interrumpe la voz. Esc dos veces pausa. Parar termina.',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'En el modo Background, Skyberga actúa en la ventana que elegiste, sin mover tu mouse ni ocupar tu teclado. Podés seguir trabajando en otro lado. Esc dos veces pausa. Parar termina.',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'En el modo Act, Skyberga mueve el mouse y escribe por vos. Mover tu mouse no lo detiene. Esc dos veces pausa. Parar termina.',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'No sé si llegó el pedido. Si Live estaba activo, terminalo con Parar.',
  },
  fr: {
    'Pause everything': 'Tout mettre en pause',
    'Esc twice pauses. Stop ends it.': 'Esc deux fois met en pause. Arrêter met fin.',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'La souris et le clavier restent à vous. Esc deux fois met en pause. Arrêter met fin.',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc interrompt la voix. Esc deux fois met en pause. Arrêter met fin.',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'En mode Background, Skyberga agit dans la fenêtre choisie, sans bouger votre souris ni prendre votre clavier. Vous pouvez continuer à travailler ailleurs. Esc deux fois met en pause. Arrêter met fin.',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'En mode Act, Skyberga déplace la souris et tape pour vous. Bouger votre souris ne l’arrête pas. Esc deux fois met en pause. Arrêter met fin.',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'Je ne sais pas si la demande est arrivée. Si Live était actif, mettez-y fin avec Arrêter.',
  },
  it: {
    'Pause everything': 'Metti tutto in pausa',
    'Esc twice pauses. Stop ends it.': 'Esc due volte mette in pausa. Ferma termina.',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'Mouse e tastiera restano a te. Esc due volte mette in pausa. Ferma termina.',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc interrompe la voce. Esc due volte mette in pausa. Ferma termina.',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'In modalità Background, Skyberga agisce nella finestra che hai scelto, senza muovere il tuo mouse né occupare la tua tastiera. Puoi continuare a lavorare altrove. Esc due volte mette in pausa. Ferma termina.',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'In modalità Act, Skyberga muove il mouse e scrive per te. Muovere il tuo mouse non lo ferma. Esc due volte mette in pausa. Ferma termina.',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'Non so se la richiesta è arrivata. Se Live era attivo, terminalo con Ferma.',
  },
  de: {
    'Pause everything': 'Alles pausieren',
    'Esc twice pauses. Stop ends it.': 'Zweimal Esc pausiert. Stopp beendet.',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'Maus und Tastatur bleiben bei dir. Zweimal Esc pausiert. Stopp beendet.',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc unterbricht die Sprachausgabe. Zweimal Esc pausiert. Stopp beendet.',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'Im Modus Background arbeitet Skyberga im gewählten Fenster, ohne deine Maus zu bewegen oder deine Tastatur zu belegen. Du kannst anderswo weiterarbeiten. Zweimal Esc pausiert. Stopp beendet.',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'Im Modus Act bewegt Skyberga die Maus und tippt für dich. Wenn du deine Maus bewegst, hält es nicht an. Zweimal Esc pausiert. Stopp beendet.',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'Ich weiß nicht, ob die Anfrage angekommen ist. Falls Live an war, beende es mit Stopp.',
  },
  pl: {
    'Pause everything': 'Wstrzymaj wszystko',
    'Esc twice pauses. Stop ends it.': 'Dwa razy Esc wstrzymuje. Zatrzymaj kończy.',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'Mysz i klawiatura zostają u Ciebie. Dwa razy Esc wstrzymuje. Zatrzymaj kończy.',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc przerywa mowę. Dwa razy Esc wstrzymuje. Zatrzymaj kończy.',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'W trybie Background Skyberga działa w wybranym oknie, nie ruszając Twojej myszy ani nie zajmując klawiatury. Możesz dalej pracować gdzie indziej. Dwa razy Esc wstrzymuje. Zatrzymaj kończy.',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'W trybie Act Skyberga porusza myszą i pisze za Ciebie. Ruch Twojej myszy go nie zatrzymuje. Dwa razy Esc wstrzymuje. Zatrzymaj kończy.',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'Nie wiem, czy prośba dotarła. Jeśli Live był włączony, zakończ go przyciskiem Zatrzymaj.',
  },
  ru: {
    'Pause everything': 'Приостановить всё',
    'Esc twice pauses. Stop ends it.': 'Esc дважды — пауза. «Остановить» завершает.',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'Мышь и клавиатура остаются у вас. Esc дважды — пауза. «Остановить» завершает.',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc прерывает речь. Esc дважды — пауза. «Остановить» завершает.',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'В режиме Background Skyberga действует в выбранном окне, не двигая вашу мышь и не занимая клавиатуру. Вы можете работать в другом месте. Esc дважды — пауза. «Остановить» завершает.',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'В режиме Act Skyberga двигает мышь и печатает за вас. Движение вашей мыши его не останавливает. Esc дважды — пауза. «Остановить» завершает.',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'Не знаю, дошёл ли запрос. Если Live был включён, завершите его кнопкой «Остановить».',
  },
  uk: {
    'Pause everything': 'Призупинити все',
    'Esc twice pauses. Stop ends it.': 'Esc двічі — пауза. «Зупинити» завершує.',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'Миша й клавіатура лишаються у вас. Esc двічі — пауза. «Зупинити» завершує.',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc перериває мовлення. Esc двічі — пауза. «Зупинити» завершує.',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'У режимі Background Skyberga діє у вибраному вікні, не рухаючи вашу мишу й не займаючи клавіатуру. Ви можете працювати в іншому місці. Esc двічі — пауза. «Зупинити» завершує.',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'У режимі Act Skyberga рухає мишу й друкує за вас. Рух вашої миші його не зупиняє. Esc двічі — пауза. «Зупинити» завершує.',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'Не знаю, чи дійшов запит. Якщо Live був увімкнений, завершіть його кнопкою «Зупинити».',
  },
  'zh-CN': {
    'Pause everything': '全部暂停',
    'Esc twice pauses. Stop ends it.': '按两次 Esc 暂停。“停止”会结束。',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      '鼠标和键盘仍由你使用。按两次 Esc 暂停。“停止”会结束。',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      '按 Esc 打断语音。按两次 Esc 暂停。“停止”会结束。',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      '在 Background 模式下，Skyberga 在你选择的窗口中操作，不会移动你的鼠标，也不会占用键盘。你可以在别处继续工作。按两次 Esc 暂停。“停止”会结束。',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      '在 Act 模式下，Skyberga 会替你移动鼠标和输入。移动你的鼠标不会让它停下。按两次 Esc 暂停。“停止”会结束。',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      '我不确定请求是否已送达。如果 Live 之前开着，请用“停止”结束它。',
  },
  'zh-TW': {
    'Pause everything': '全部暫停',
    'Esc twice pauses. Stop ends it.': '按兩次 Esc 暫停。「停止」會結束。',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      '滑鼠和鍵盤仍由你使用。按兩次 Esc 暫停。「停止」會結束。',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      '按 Esc 打斷語音。按兩次 Esc 暫停。「停止」會結束。',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      '在 Background 模式下，Skyberga 在你選擇的視窗中操作，不會移動你的滑鼠，也不會占用鍵盤。你可以在別處繼續工作。按兩次 Esc 暫停。「停止」會結束。',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      '在 Act 模式下，Skyberga 會替你移動滑鼠和輸入。移動你的滑鼠不會讓它停下。按兩次 Esc 暫停。「停止」會結束。',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      '我不確定要求是否已送達。如果 Live 之前開著，請用「停止」結束它。',
  },
  ja: {
    'Pause everything': 'すべて一時停止',
    'Esc twice pauses. Stop ends it.': 'Esc を 2 回押すと一時停止、「停止」で終了します。',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'マウスとキーボードはそのまま使えます。Esc を 2 回押すと一時停止、「停止」で終了します。',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc で音声を中断します。Esc を 2 回押すと一時停止、「停止」で終了します。',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'Background モードでは、選んだウインドウの中で Skyberga が操作します。あなたのマウスは動かさず、キーボードも使いません。ほかの場所で作業を続けられます。Esc を 2 回押すと一時停止、「停止」で終了します。',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'Act モードでは、Skyberga があなたの代わりにマウスを動かし、入力します。あなたがマウスを動かしても止まりません。Esc を 2 回押すと一時停止、「停止」で終了します。',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      '依頼が届いたかどうかわかりません。Live がオンだった場合は「停止」で終了してください。',
  },
  ko: {
    'Pause everything': '모두 일시 정지',
    'Esc twice pauses. Stop ends it.': 'Esc를 두 번 누르면 일시 정지되고, 중지를 누르면 끝납니다.',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      '마우스와 키보드는 그대로 쓸 수 있습니다. Esc를 두 번 누르면 일시 정지되고, 중지를 누르면 끝납니다.',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc를 누르면 음성이 중단됩니다. Esc를 두 번 누르면 일시 정지되고, 중지를 누르면 끝납니다.',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'Background 모드에서 Skyberga는 선택한 창에서 작업하며, 마우스를 움직이거나 키보드를 차지하지 않습니다. 다른 곳에서 계속 일할 수 있습니다. Esc를 두 번 누르면 일시 정지되고, 중지를 누르면 끝납니다.',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'Act 모드에서 Skyberga는 대신 마우스를 움직이고 입력합니다. 내 마우스를 움직여도 멈추지 않습니다. Esc를 두 번 누르면 일시 정지되고, 중지를 누르면 끝납니다.',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      '요청이 전달되었는지 알 수 없습니다. Live가 켜져 있었다면 중지로 끝내세요.',
  },
  th: {
    'Pause everything': 'หยุดทั้งหมดชั่วคราว',
    'Esc twice pauses. Stop ends it.': 'กด Esc สองครั้งเพื่อหยุดชั่วคราว กด “หยุด” เพื่อจบ',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'เมาส์และคีย์บอร์ดยังเป็นของคุณ กด Esc สองครั้งเพื่อหยุดชั่วคราว กด “หยุด” เพื่อจบ',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'กด Esc เพื่อขัดจังหวะเสียงพูด กด Esc สองครั้งเพื่อหยุดชั่วคราว กด “หยุด” เพื่อจบ',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'ในโหมด Background Skyberga จะทำงานในหน้าต่างที่คุณเลือก โดยไม่ขยับเมาส์หรือใช้คีย์บอร์ดของคุณ คุณทำงานที่อื่นต่อได้ กด Esc สองครั้งเพื่อหยุดชั่วคราว กด “หยุด” เพื่อจบ',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'ในโหมด Act Skyberga จะขยับเมาส์และพิมพ์แทนคุณ การขยับเมาส์ของคุณไม่ทำให้หยุด กด Esc สองครั้งเพื่อหยุดชั่วคราว กด “หยุด” เพื่อจบ',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'ไม่ทราบว่าคำขอส่งถึงหรือไม่ หาก Live เปิดอยู่ ให้จบด้วย “หยุด”',
  },
  id: {
    'Pause everything': 'Jeda semua',
    'Esc twice pauses. Stop ends it.': 'Esc dua kali menjeda. Hentikan mengakhiri.',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'Mouse dan keyboard tetap milik Anda. Esc dua kali menjeda. Hentikan mengakhiri.',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc memotong suara. Esc dua kali menjeda. Hentikan mengakhiri.',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'Dalam mode Background, Skyberga bekerja di jendela yang Anda pilih, tanpa menggerakkan mouse atau memakai keyboard Anda. Anda bisa tetap bekerja di tempat lain. Esc dua kali menjeda. Hentikan mengakhiri.',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'Dalam mode Act, Skyberga menggerakkan mouse dan mengetik untuk Anda. Menggerakkan mouse Anda tidak menghentikannya. Esc dua kali menjeda. Hentikan mengakhiri.',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'Saya tidak tahu apakah permintaan sampai. Jika Live tadi aktif, akhiri dengan Hentikan.',
  },
  hi: {
    'Pause everything': 'सब कुछ रोककर रखें',
    'Esc twice pauses. Stop ends it.':
      'Esc दो बार दबाने से काम रुकता है। “बंद करें” से खत्म होता है।',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'माउस और कीबोर्ड आपके पास रहते हैं। Esc दो बार दबाने से काम रुकता है। “बंद करें” से खत्म होता है।',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc आवाज़ को बीच में रोकता है। Esc दो बार दबाने से काम रुकता है। “बंद करें” से खत्म होता है।',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'Background मोड में Skyberga आपकी चुनी हुई विंडो में काम करता है, आपका माउस हिलाए या कीबोर्ड लिए बिना। आप कहीं और काम जारी रख सकते हैं। Esc दो बार दबाने से काम रुकता है। “बंद करें” से खत्म होता है।',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'Act मोड में Skyberga आपके लिए माउस चलाता और टाइप करता है। आपका माउस हिलाने से यह नहीं रुकता। Esc दो बार दबाने से काम रुकता है। “बंद करें” से खत्म होता है।',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'पता नहीं कि अनुरोध पहुँचा या नहीं। अगर Live चालू था, तो उसे “बंद करें” से खत्म करें।',
  },
  bn: {
    'Pause everything': 'সব কিছুতে বিরতি দিন',
    'Esc twice pauses. Stop ends it.': 'Esc দুবার চাপলে বিরতি। “থামান” চাপলে শেষ।',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'মাউস ও কিবোর্ড আপনার কাছেই থাকে। Esc দুবার চাপলে বিরতি। “থামান” চাপলে শেষ।',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc কথা থামিয়ে দেয়। Esc দুবার চাপলে বিরতি। “থামান” চাপলে শেষ।',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'Background মোডে Skyberga আপনার বেছে নেওয়া উইন্ডোতে কাজ করে, আপনার মাউস না নাড়িয়ে বা কিবোর্ড না নিয়ে। আপনি অন্য জায়গায় কাজ চালিয়ে যেতে পারেন। Esc দুবার চাপলে বিরতি। “থামান” চাপলে শেষ।',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'Act মোডে Skyberga আপনার হয়ে মাউস নাড়ায় ও টাইপ করে। আপনার মাউস নাড়ালে এটি থামে না। Esc দুবার চাপলে বিরতি। “থামান” চাপলে শেষ।',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'অনুরোধ পৌঁছেছে কি না জানি না। Live চালু থাকলে “থামান” দিয়ে শেষ করুন।',
  },
  ur: {
    'Pause everything': 'سب کچھ وقفے پر رکھیں',
    'Esc twice pauses. Stop ends it.': 'Esc دو بار دبانے سے وقفہ ہوتا ہے۔ ”روکیں“ ختم کرتا ہے۔',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'ماؤس اور کی بورڈ آپ کے پاس رہتے ہیں۔ Esc دو بار دبانے سے وقفہ ہوتا ہے۔ ”روکیں“ ختم کرتا ہے۔',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc آواز کو بیچ میں روکتا ہے۔ Esc دو بار دبانے سے وقفہ ہوتا ہے۔ ”روکیں“ ختم کرتا ہے۔',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'Background موڈ میں Skyberga آپ کی چنی ہوئی ونڈو میں کام کرتا ہے، آپ کا ماؤس ہلائے یا کی بورڈ لیے بغیر۔ آپ کہیں اور کام جاری رکھ سکتے ہیں۔ Esc دو بار دبانے سے وقفہ ہوتا ہے۔ ”روکیں“ ختم کرتا ہے۔',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'Act موڈ میں Skyberga آپ کے لیے ماؤس چلاتا اور ٹائپ کرتا ہے۔ آپ کا ماؤس ہلانے سے یہ نہیں رکتا۔ Esc دو بار دبانے سے وقفہ ہوتا ہے۔ ”روکیں“ ختم کرتا ہے۔',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'معلوم نہیں درخواست پہنچی یا نہیں۔ اگر Live چل رہا تھا تو اسے ”روکیں“ سے ختم کریں۔',
  },
  gn: {
    'Pause everything': 'Emombyta sapy’a opaite',
    'Esc twice pauses. Stop ends it.': 'Esc mokõi jey ombopytu’u. Mombyta omohu’ã.',
    'Your mouse and keyboard stay with you. Esc twice pauses. Stop ends it.':
      'Ne anguja ha ne tairenda opyta nendive. Esc mokõi jey ombopytu’u. Mombyta omohu’ã.',
    'Esc interrupts the speech. Esc twice pauses. Stop ends it.':
      'Esc omokirirĩ ñe’ẽ. Esc mokõi jey ombopytu’u. Mombyta omohu’ã.',
    'In Background mode Skyberga acts in the window you chose, without moving your mouse or taking your keyboard. You can keep working elsewhere. Esc twice pauses. Stop ends it.':
      'Background-pe, Skyberga omba’apo ovetã reiporavóvape, omomýi’ỹre ne anguja ha oipuru’ỹre ne tairenda. Ikatu remba’apove ambue hendápe. Esc mokõi jey ombopytu’u. Mombyta omohu’ã.',
    'In Act mode Skyberga moves the mouse and types for you. Moving your mouse does not stop it. Esc twice pauses. Stop ends it.':
      'Act-pe, Skyberga omomýi anguja ha ohai nderehehápe. Remomýiramo ne anguja ndopytái. Esc mokõi jey ombopytu’u. Mombyta omohu’ã.',
    'I do not know whether the request arrived. If Live was on, end it with Stop.':
      'Ndaikuaái oguahẽpa pe mba’ejerure. Live oñemyandy ramo, emohu’ã Mombyta rupive.',
  },
}
