/* eslint-disable max-lines, sonarjs/no-hardcoded-passwords -- One table per app language; field names, not secrets. */
import type { Locale } from '../../i18n/languages.ts'

// How to point, said where the person needs it, and why nothing was taken when nothing was.
export const POINT_HELP_PT_BR = {
  'Point|do': 'Apontar',
  'Hold {keys} and click what you want.': 'Segure {keys} e clique no que você quer.',
  'Hold {keys} and click what you want, or write below.':
    'Segure {keys} e clique no que você quer, ou escreva abaixo.',
  'Hold the keys and click what you want, or drag over an area.':
    'Segure as teclas e clique no que você quer, ou arraste sobre uma área.',
  'Click what you want, or drag over an area. Esc leaves.':
    'Clique no que você quer, ou arraste sobre uma área. Esc sai.',
  'Click or drag · Esc leaves': 'Clique ou arraste · Esc sai',
  'Show me what you mean': 'Mostre do que você está falando',
  'For example: click a button and ask “what is this for?”':
    'Por exemplo: clique num botão e pergunte “para que serve isto?”',
  'To point, turn on Accessibility for Mexerica in macOS.':
    'Para apontar, ligue a Acessibilidade do Mexerica no macOS.',
  'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
    'Para eu ver o que você aponta, ligue a Gravação de Tela do Mexerica no macOS.',
  'A password field is in use. Leave it, then point again.':
    'Há um campo de senha em uso. Saia dele e aponte de novo.',
  'I do not look inside Mexerica. Click something in another app.':
    'Não olho dentro do Mexerica. Clique em algo de outro app.',
  'This app or page is protected, so I do not look at it. Click another one.':
    'Este app ou página é protegido, então não olho. Clique em outro.',
  'I could not see what you clicked. Try once more.':
    'Não consegui ver o que você clicou. Tente mais uma vez.',
  'Open System Settings': 'Abrir Ajustes do Sistema',
} as const

export type PointHelpKey = keyof typeof POINT_HELP_PT_BR

export const POINT_HELP_LOCALES: Record<Exclude<Locale, 'en'>, Record<PointHelpKey, string>> = {
  'pt-BR': POINT_HELP_PT_BR,
  'pt-PT': {
    'Point|do': 'Apontar',
    'Hold {keys} and click what you want.': 'Mantenha {keys} e clique no que quer.',
    'Hold {keys} and click what you want, or write below.':
      'Mantenha {keys} e clique no que quer, ou escreva abaixo.',
    'Hold the keys and click what you want, or drag over an area.':
      'Mantenha as teclas e clique no que quer, ou arraste sobre uma área.',
    'Click what you want, or drag over an area. Esc leaves.':
      'Clique no que quer, ou arraste sobre uma área. Esc sai.',
    'Click or drag · Esc leaves': 'Clique ou arraste · Esc sai',
    'Show me what you mean': 'Mostre do que está a falar',
    'For example: click a button and ask “what is this for?”':
      'Por exemplo: clique num botão e pergunte “para que serve isto?”',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'Para apontar, ative a Acessibilidade do Mexerica no macOS.',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'Para eu ver o que aponta, ative a Gravação de Ecrã do Mexerica no macOS.',
    'A password field is in use. Leave it, then point again.':
      'Há um campo de palavra-passe em uso. Saia dele e aponte de novo.',
    'I do not look inside Mexerica. Click something in another app.':
      'Não olho para dentro do Mexerica. Clique em algo de outra app.',
    'This app or page is protected, so I do not look at it. Click another one.':
      'Esta app ou página está protegida, por isso não olho. Clique noutra.',
    'I could not see what you clicked. Try once more.':
      'Não consegui ver onde clicou. Tente mais uma vez.',
    'Open System Settings': 'Abrir Definições do Sistema',
  },
  es: {
    'Point|do': 'Señalar',
    'Hold {keys} and click what you want.': 'Mantén {keys} y haz clic en lo que quieras.',
    'Hold {keys} and click what you want, or write below.':
      'Mantén {keys} y haz clic en lo que quieras, o escribe abajo.',
    'Hold the keys and click what you want, or drag over an area.':
      'Mantén las teclas y haz clic en lo que quieras, o arrastra sobre un área.',
    'Click what you want, or drag over an area. Esc leaves.':
      'Haz clic en lo que quieras, o arrastra sobre un área. Esc sale.',
    'Click or drag · Esc leaves': 'Haz clic o arrastra · Esc sale',
    'Show me what you mean': 'Muéstrame de qué hablas',
    'For example: click a button and ask “what is this for?”':
      'Por ejemplo: haz clic en un botón y pregunta “¿para qué sirve esto?”',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'Para señalar, activa Accesibilidad para Mexerica en macOS.',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'Para que vea lo que señalas, activa Grabación de pantalla para Mexerica en macOS.',
    'A password field is in use. Leave it, then point again.':
      'Hay un campo de contraseña en uso. Sal de él y señala de nuevo.',
    'I do not look inside Mexerica. Click something in another app.':
      'No miro dentro de Mexerica. Haz clic en algo de otra app.',
    'This app or page is protected, so I do not look at it. Click another one.':
      'Esta app o página está protegida, así que no la miro. Haz clic en otra.',
    'I could not see what you clicked. Try once more.':
      'No pude ver dónde hiciste clic. Inténtalo una vez más.',
    'Open System Settings': 'Abrir Ajustes del Sistema',
  },
  'es-AR': {
    'Point|do': 'Señalar',
    'Hold {keys} and click what you want.': 'Mantené {keys} y hacé clic en lo que quieras.',
    'Hold {keys} and click what you want, or write below.':
      'Mantené {keys} y hacé clic en lo que quieras, o escribí abajo.',
    'Hold the keys and click what you want, or drag over an area.':
      'Mantené las teclas y hacé clic en lo que quieras, o arrastrá sobre un área.',
    'Click what you want, or drag over an area. Esc leaves.':
      'Hacé clic en lo que quieras, o arrastrá sobre un área. Esc sale.',
    'Click or drag · Esc leaves': 'Hacé clic o arrastrá · Esc sale',
    'Show me what you mean': 'Mostrame de qué hablás',
    'For example: click a button and ask “what is this for?”':
      'Por ejemplo: hacé clic en un botón y preguntá “¿para qué sirve esto?”',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'Para señalar, activá Accesibilidad para Mexerica en macOS.',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'Para que vea lo que señalás, activá Grabación de pantalla para Mexerica en macOS.',
    'A password field is in use. Leave it, then point again.':
      'Hay un campo de contraseña en uso. Salí de él y señalá de nuevo.',
    'I do not look inside Mexerica. Click something in another app.':
      'No miro dentro de Mexerica. Hacé clic en algo de otra app.',
    'This app or page is protected, so I do not look at it. Click another one.':
      'Esta app o página está protegida, así que no la miro. Hacé clic en otra.',
    'I could not see what you clicked. Try once more.':
      'No pude ver dónde hiciste clic. Probá una vez más.',
    'Open System Settings': 'Abrir Ajustes del Sistema',
  },
  fr: {
    'Point|do': 'Pointer',
    'Hold {keys} and click what you want.': 'Maintenez {keys} et cliquez sur ce que vous voulez.',
    'Hold {keys} and click what you want, or write below.':
      'Maintenez {keys} et cliquez sur ce que vous voulez, ou écrivez ci-dessous.',
    'Hold the keys and click what you want, or drag over an area.':
      'Maintenez les touches et cliquez sur ce que vous voulez, ou faites glisser sur une zone.',
    'Click what you want, or drag over an area. Esc leaves.':
      'Cliquez sur ce que vous voulez, ou faites glisser sur une zone. Échap pour quitter.',
    'Click or drag · Esc leaves': 'Cliquez ou faites glisser · Échap pour quitter',
    'Show me what you mean': 'Montrez-moi de quoi vous parlez',
    'For example: click a button and ask “what is this for?”':
      'Par exemple : cliquez sur un bouton et demandez « à quoi ça sert ? »',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'Pour pointer, activez l’Accessibilité pour Mexerica dans macOS.',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'Pour que je voie ce que vous pointez, activez l’Enregistrement de l’écran pour Mexerica dans macOS.',
    'A password field is in use. Leave it, then point again.':
      'Un champ de mot de passe est utilisé. Quittez-le, puis pointez à nouveau.',
    'I do not look inside Mexerica. Click something in another app.':
      'Je ne regarde pas dans Mexerica. Cliquez sur un élément d’une autre app.',
    'This app or page is protected, so I do not look at it. Click another one.':
      'Cette app ou page est protégée, je ne la regarde donc pas. Cliquez sur une autre.',
    'I could not see what you clicked. Try once more.':
      'Je n’ai pas pu voir où vous avez cliqué. Réessayez une fois.',
    'Open System Settings': 'Ouvrir Réglages Système',
  },
  it: {
    'Point|do': 'Indica',
    'Hold {keys} and click what you want.': 'Tieni premuti {keys} e fai clic su ciò che vuoi.',
    'Hold {keys} and click what you want, or write below.':
      'Tieni premuti {keys} e fai clic su ciò che vuoi, o scrivi qui sotto.',
    'Hold the keys and click what you want, or drag over an area.':
      'Tieni premuti i tasti e fai clic su ciò che vuoi, o trascina su un’area.',
    'Click what you want, or drag over an area. Esc leaves.':
      'Fai clic su ciò che vuoi, o trascina su un’area. Esc per uscire.',
    'Click or drag · Esc leaves': 'Fai clic o trascina · Esc per uscire',
    'Show me what you mean': 'Mostrami di cosa parli',
    'For example: click a button and ask “what is this for?”':
      'Per esempio: fai clic su un pulsante e chiedi “a cosa serve?”',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'Per indicare, attiva Accessibilità per Mexerica in macOS.',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'Per farmi vedere ciò che indichi, attiva Registrazione schermo per Mexerica in macOS.',
    'A password field is in use. Leave it, then point again.':
      'È in uso un campo password. Esci dal campo e indica di nuovo.',
    'I do not look inside Mexerica. Click something in another app.':
      'Non guardo dentro Mexerica. Fai clic su qualcosa in un’altra app.',
    'This app or page is protected, so I do not look at it. Click another one.':
      'Questa app o pagina è protetta, quindi non la guardo. Fai clic su un’altra.',
    'I could not see what you clicked. Try once more.':
      'Non sono riuscito a vedere dove hai fatto clic. Prova ancora una volta.',
    'Open System Settings': 'Apri Impostazioni di Sistema',
  },
  de: {
    'Point|do': 'Zeigen',
    'Hold {keys} and click what you want.':
      'Halte {keys} gedrückt und klicke auf das, was du willst.',
    'Hold {keys} and click what you want, or write below.':
      'Halte {keys} gedrückt und klicke auf das, was du willst, oder schreib unten.',
    'Hold the keys and click what you want, or drag over an area.':
      'Halte die Tasten gedrückt und klicke auf das, was du willst, oder ziehe über einen Bereich.',
    'Click what you want, or drag over an area. Esc leaves.':
      'Klicke auf das, was du willst, oder ziehe über einen Bereich. Esc beendet.',
    'Click or drag · Esc leaves': 'Klicken oder ziehen · Esc beendet',
    'Show me what you mean': 'Zeig mir, was du meinst',
    'For example: click a button and ask “what is this for?”':
      'Zum Beispiel: Klicke auf eine Schaltfläche und frage „Wofür ist das?“',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'Zum Zeigen aktiviere in macOS die Bedienungshilfen für Mexerica.',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'Damit ich sehe, worauf du zeigst, aktiviere in macOS die Bildschirmaufnahme für Mexerica.',
    'A password field is in use. Leave it, then point again.':
      'Ein Passwortfeld ist aktiv. Verlasse es und zeige dann noch einmal.',
    'I do not look inside Mexerica. Click something in another app.':
      'Ich schaue nicht in Mexerica hinein. Klicke auf etwas in einer anderen App.',
    'This app or page is protected, so I do not look at it. Click another one.':
      'Diese App oder Seite ist geschützt, deshalb schaue ich nicht hinein. Klicke auf eine andere.',
    'I could not see what you clicked. Try once more.':
      'Ich konnte nicht sehen, worauf du geklickt hast. Versuch es noch einmal.',
    'Open System Settings': 'Systemeinstellungen öffnen',
  },
  pl: {
    'Point|do': 'Wskaż',
    'Hold {keys} and click what you want.': 'Przytrzymaj {keys} i kliknij to, o co chodzi.',
    'Hold {keys} and click what you want, or write below.':
      'Przytrzymaj {keys} i kliknij to, o co chodzi, albo napisz poniżej.',
    'Hold the keys and click what you want, or drag over an area.':
      'Przytrzymaj klawisze i kliknij to, o co chodzi, albo przeciągnij po obszarze.',
    'Click what you want, or drag over an area. Esc leaves.':
      'Kliknij to, o co chodzi, albo przeciągnij po obszarze. Esc kończy.',
    'Click or drag · Esc leaves': 'Kliknij lub przeciągnij · Esc kończy',
    'Show me what you mean': 'Pokaż mi, o czym mówisz',
    'For example: click a button and ask “what is this for?”':
      'Na przykład: kliknij przycisk i zapytaj „do czego to służy?”',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'Aby wskazywać, włącz w macOS Dostępność dla Mexerica.',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'Abym widział, co wskazujesz, włącz w macOS Nagrywanie ekranu dla Mexerica.',
    'A password field is in use. Leave it, then point again.':
      'Używane jest pole hasła. Opuść je i wskaż ponownie.',
    'I do not look inside Mexerica. Click something in another app.':
      'Nie zaglądam do Mexerica. Kliknij coś w innej aplikacji.',
    'This app or page is protected, so I do not look at it. Click another one.':
      'Ta aplikacja lub strona jest chroniona, więc na nią nie patrzę. Kliknij inną.',
    'I could not see what you clicked. Try once more.':
      'Nie udało mi się zobaczyć, co kliknięto. Spróbuj jeszcze raz.',
    'Open System Settings': 'Otwórz Ustawienia systemowe',
  },
  ru: {
    'Point|do': 'Указать',
    'Hold {keys} and click what you want.': 'Удерживайте {keys} и нажмите на то, что нужно.',
    'Hold {keys} and click what you want, or write below.':
      'Удерживайте {keys} и нажмите на то, что нужно, или напишите ниже.',
    'Hold the keys and click what you want, or drag over an area.':
      'Удерживайте клавиши и нажмите на то, что нужно, или обведите область.',
    'Click what you want, or drag over an area. Esc leaves.':
      'Нажмите на то, что нужно, или обведите область. Esc — выход.',
    'Click or drag · Esc leaves': 'Нажмите или обведите · Esc — выход',
    'Show me what you mean': 'Покажите, о чём речь',
    'For example: click a button and ask “what is this for?”':
      'Например: нажмите на кнопку и спросите «для чего это?»',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'Чтобы указывать, включите для Mexerica Универсальный доступ в macOS.',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'Чтобы я видел, на что вы указываете, включите для Mexerica Запись экрана в macOS.',
    'A password field is in use. Leave it, then point again.':
      'Сейчас используется поле пароля. Выйдите из него и укажите снова.',
    'I do not look inside Mexerica. Click something in another app.':
      'Я не смотрю внутрь Mexerica. Нажмите на что-нибудь в другом приложении.',
    'This app or page is protected, so I do not look at it. Click another one.':
      'Это приложение или страница защищены, поэтому я не смотрю. Нажмите на другое.',
    'I could not see what you clicked. Try once more.':
      'Не удалось увидеть, на что вы нажали. Попробуйте ещё раз.',
    'Open System Settings': 'Открыть Системные настройки',
  },
  uk: {
    'Point|do': 'Вказати',
    'Hold {keys} and click what you want.': 'Утримуйте {keys} і клацніть те, що потрібно.',
    'Hold {keys} and click what you want, or write below.':
      'Утримуйте {keys} і клацніть те, що потрібно, або напишіть нижче.',
    'Hold the keys and click what you want, or drag over an area.':
      'Утримуйте клавіші й клацніть те, що потрібно, або обведіть область.',
    'Click what you want, or drag over an area. Esc leaves.':
      'Клацніть те, що потрібно, або обведіть область. Esc — вихід.',
    'Click or drag · Esc leaves': 'Клацніть або обведіть · Esc — вихід',
    'Show me what you mean': 'Покажіть, про що мова',
    'For example: click a button and ask “what is this for?”':
      'Наприклад: клацніть кнопку й запитайте «для чого це?»',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'Щоб вказувати, увімкніть для Mexerica Доступність у macOS.',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'Щоб я бачив, на що ви вказуєте, увімкніть для Mexerica Запис екрана в macOS.',
    'A password field is in use. Leave it, then point again.':
      'Зараз використовується поле пароля. Вийдіть із нього й вкажіть знову.',
    'I do not look inside Mexerica. Click something in another app.':
      'Я не дивлюся всередину Mexerica. Клацніть щось в іншій програмі.',
    'This app or page is protected, so I do not look at it. Click another one.':
      'Ця програма або сторінка захищена, тому я не дивлюся. Клацніть іншу.',
    'I could not see what you clicked. Try once more.':
      'Не вдалося побачити, що ви клацнули. Спробуйте ще раз.',
    'Open System Settings': 'Відкрити Системні параметри',
  },
  'zh-CN': {
    'Point|do': '指向',
    'Hold {keys} and click what you want.': '按住 {keys} 并点击你想要的内容。',
    'Hold {keys} and click what you want, or write below.':
      '按住 {keys} 并点击你想要的内容，或在下方输入。',
    'Hold the keys and click what you want, or drag over an area.':
      '按住按键并点击你想要的内容，或拖选一个区域。',
    'Click what you want, or drag over an area. Esc leaves.':
      '点击你想要的内容，或拖选一个区域。按 Esc 退出。',
    'Click or drag · Esc leaves': '点击或拖选 · Esc 退出',
    'Show me what you mean': '指给我看',
    'For example: click a button and ask “what is this for?”':
      '例如：点击一个按钮，然后问“这是做什么用的？”',
    'To point, turn on Accessibility for Mexerica in macOS.':
      '要使用指向，请在 macOS 中为 Mexerica 打开“辅助功能”。',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      '要让我看到你指向的内容，请在 macOS 中为 Mexerica 打开“屏幕录制”。',
    'A password field is in use. Leave it, then point again.':
      '正在使用密码字段。请离开该字段，然后重新指向。',
    'I do not look inside Mexerica. Click something in another app.':
      '我不会查看 Mexerica 内部。请点击其他应用中的内容。',
    'This app or page is protected, so I do not look at it. Click another one.':
      '此应用或页面受保护，所以我不会查看。请点击其他内容。',
    'I could not see what you clicked. Try once more.': '我没能看到你点击的内容。请再试一次。',
    'Open System Settings': '打开系统设置',
  },
  'zh-TW': {
    'Point|do': '指向',
    'Hold {keys} and click what you want.': '按住 {keys} 並點按你想要的內容。',
    'Hold {keys} and click what you want, or write below.':
      '按住 {keys} 並點按你想要的內容，或在下方輸入。',
    'Hold the keys and click what you want, or drag over an area.':
      '按住按鍵並點按你想要的內容，或拖選一個區域。',
    'Click what you want, or drag over an area. Esc leaves.':
      '點按你想要的內容，或拖選一個區域。按 Esc 離開。',
    'Click or drag · Esc leaves': '點按或拖選 · Esc 離開',
    'Show me what you mean': '指給我看',
    'For example: click a button and ask “what is this for?”':
      '例如：點按一個按鈕，然後問「這是做什麼用的？」',
    'To point, turn on Accessibility for Mexerica in macOS.':
      '若要指向，請在 macOS 中為 Mexerica 開啟「輔助使用」。',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      '若要讓我看到你指向的內容，請在 macOS 中為 Mexerica 開啟「螢幕錄製」。',
    'A password field is in use. Leave it, then point again.':
      '正在使用密碼欄位。請離開該欄位，然後重新指向。',
    'I do not look inside Mexerica. Click something in another app.':
      '我不會查看 Mexerica 內部。請點按其他 App 中的內容。',
    'This app or page is protected, so I do not look at it. Click another one.':
      '此 App 或頁面受保護，所以我不會查看。請點按其他內容。',
    'I could not see what you clicked. Try once more.': '我沒能看到你點按的內容。請再試一次。',
    'Open System Settings': '打開系統設定',
  },
  ja: {
    'Point|do': '指し示す',
    'Hold {keys} and click what you want.': '{keys} を押したまま、対象をクリックします。',
    'Hold {keys} and click what you want, or write below.':
      '{keys} を押したまま対象をクリックするか、下に入力してください。',
    'Hold the keys and click what you want, or drag over an area.':
      'キーを押したまま対象をクリックするか、範囲をドラッグします。',
    'Click what you want, or drag over an area. Esc leaves.':
      '対象をクリックするか、範囲をドラッグしてください。Esc で終了します。',
    'Click or drag · Esc leaves': 'クリックまたはドラッグ · Esc で終了',
    'Show me what you mean': '何のことか見せてください',
    'For example: click a button and ask “what is this for?”':
      '例：ボタンをクリックして「これは何に使うの？」と聞く',
    'To point, turn on Accessibility for Mexerica in macOS.':
      '指し示すには、macOS で Mexerica のアクセシビリティをオンにしてください。',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      '指したものを見るには、macOS で Mexerica の画面収録をオンにしてください。',
    'A password field is in use. Leave it, then point again.':
      'パスワード欄を使用中です。欄から出て、もう一度指し示してください。',
    'I do not look inside Mexerica. Click something in another app.':
      'Mexerica の中は見ません。別のアプリのものをクリックしてください。',
    'This app or page is protected, so I do not look at it. Click another one.':
      'このアプリまたはページは保護されているため見ません。別のものをクリックしてください。',
    'I could not see what you clicked. Try once more.':
      'クリックしたものを確認できませんでした。もう一度お試しください。',
    'Open System Settings': 'システム設定を開く',
  },
  ko: {
    'Point|do': '가리키기',
    'Hold {keys} and click what you want.': '{keys}를 누른 채 원하는 것을 클릭하세요.',
    'Hold {keys} and click what you want, or write below.':
      '{keys}를 누른 채 원하는 것을 클릭하거나 아래에 쓰세요.',
    'Hold the keys and click what you want, or drag over an area.':
      '키를 누른 채 원하는 것을 클릭하거나 영역을 드래그하세요.',
    'Click what you want, or drag over an area. Esc leaves.':
      '원하는 것을 클릭하거나 영역을 드래그하세요. Esc로 나갑니다.',
    'Click or drag · Esc leaves': '클릭하거나 드래그 · Esc로 나가기',
    'Show me what you mean': '무엇을 말하는지 보여 주세요',
    'For example: click a button and ask “what is this for?”':
      '예: 버튼을 클릭하고 “이건 뭐 하는 거예요?”라고 물어보세요.',
    'To point, turn on Accessibility for Mexerica in macOS.':
      '가리키려면 macOS에서 Mexerica의 손쉬운 사용을 켜세요.',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      '가리킨 것을 볼 수 있도록 macOS에서 Mexerica의 화면 기록을 켜세요.',
    'A password field is in use. Leave it, then point again.':
      '비밀번호 입력란을 사용 중입니다. 입력란에서 나온 뒤 다시 가리키세요.',
    'I do not look inside Mexerica. Click something in another app.':
      'Mexerica 안은 보지 않습니다. 다른 앱에서 클릭하세요.',
    'This app or page is protected, so I do not look at it. Click another one.':
      '보호된 앱 또는 페이지라서 보지 않습니다. 다른 것을 클릭하세요.',
    'I could not see what you clicked. Try once more.':
      '클릭한 것을 보지 못했습니다. 한 번 더 시도하세요.',
    'Open System Settings': '시스템 설정 열기',
  },
  th: {
    'Point|do': 'ชี้',
    'Hold {keys} and click what you want.': 'กด {keys} ค้างไว้แล้วคลิกสิ่งที่คุณต้องการ',
    'Hold {keys} and click what you want, or write below.':
      'กด {keys} ค้างไว้แล้วคลิกสิ่งที่คุณต้องการ หรือพิมพ์ด้านล่าง',
    'Hold the keys and click what you want, or drag over an area.':
      'กดปุ่มค้างไว้แล้วคลิกสิ่งที่คุณต้องการ หรือลากคลุมพื้นที่',
    'Click what you want, or drag over an area. Esc leaves.':
      'คลิกสิ่งที่คุณต้องการ หรือลากคลุมพื้นที่ กด Esc เพื่อออก',
    'Click or drag · Esc leaves': 'คลิกหรือลาก · Esc เพื่อออก',
    'Show me what you mean': 'ชี้ให้ฉันดูว่าหมายถึงอะไร',
    'For example: click a button and ask “what is this for?”':
      'ตัวอย่าง: คลิกปุ่มแล้วถามว่า “อันนี้ใช้ทำอะไร”',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'หากต้องการชี้ ให้เปิดการช่วยการเข้าถึงสำหรับ Mexerica ใน macOS',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'เพื่อให้ฉันเห็นสิ่งที่คุณชี้ ให้เปิดการบันทึกหน้าจอสำหรับ Mexerica ใน macOS',
    'A password field is in use. Leave it, then point again.':
      'กำลังใช้ช่องรหัสผ่านอยู่ ออกจากช่องนั้นแล้วชี้อีกครั้ง',
    'I do not look inside Mexerica. Click something in another app.':
      'ฉันไม่ดูภายใน Mexerica คลิกสิ่งที่อยู่ในแอปอื่น',
    'This app or page is protected, so I do not look at it. Click another one.':
      'แอปหรือหน้านี้ได้รับการป้องกัน ฉันจึงไม่ดู คลิกที่อื่นแทน',
    'I could not see what you clicked. Try once more.': 'ฉันมองไม่เห็นสิ่งที่คุณคลิก ลองอีกครั้ง',
    'Open System Settings': 'เปิดการตั้งค่าระบบ',
  },
  id: {
    'Point|do': 'Tunjuk',
    'Hold {keys} and click what you want.': 'Tahan {keys} dan klik yang Anda mau.',
    'Hold {keys} and click what you want, or write below.':
      'Tahan {keys} dan klik yang Anda mau, atau tulis di bawah.',
    'Hold the keys and click what you want, or drag over an area.':
      'Tahan tombolnya dan klik yang Anda mau, atau seret di atas suatu area.',
    'Click what you want, or drag over an area. Esc leaves.':
      'Klik yang Anda mau, atau seret di atas suatu area. Esc untuk keluar.',
    'Click or drag · Esc leaves': 'Klik atau seret · Esc untuk keluar',
    'Show me what you mean': 'Tunjukkan maksud Anda',
    'For example: click a button and ask “what is this for?”':
      'Contohnya: klik sebuah tombol lalu tanya “ini untuk apa?”',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'Untuk menunjuk, aktifkan Aksesibilitas untuk Mexerica di macOS.',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'Agar saya melihat yang Anda tunjuk, aktifkan Perekaman Layar untuk Mexerica di macOS.',
    'A password field is in use. Leave it, then point again.':
      'Kolom kata sandi sedang dipakai. Keluar dari kolom itu, lalu tunjuk lagi.',
    'I do not look inside Mexerica. Click something in another app.':
      'Saya tidak melihat isi Mexerica. Klik sesuatu di aplikasi lain.',
    'This app or page is protected, so I do not look at it. Click another one.':
      'Aplikasi atau halaman ini dilindungi, jadi saya tidak melihatnya. Klik yang lain.',
    'I could not see what you clicked. Try once more.':
      'Saya tidak bisa melihat yang Anda klik. Coba sekali lagi.',
    'Open System Settings': 'Buka Pengaturan Sistem',
  },
  hi: {
    'Point|do': 'दिखाएँ',
    'Hold {keys} and click what you want.': '{keys} दबाए रखें और जो चाहिए उस पर क्लिक करें।',
    'Hold {keys} and click what you want, or write below.':
      '{keys} दबाए रखें और जो चाहिए उस पर क्लिक करें, या नीचे लिखें।',
    'Hold the keys and click what you want, or drag over an area.':
      'कुंजियाँ दबाए रखें और जो चाहिए उस पर क्लिक करें, या किसी हिस्से पर खींचें।',
    'Click what you want, or drag over an area. Esc leaves.':
      'जो चाहिए उस पर क्लिक करें, या किसी हिस्से पर खींचें। Esc से बाहर निकलें।',
    'Click or drag · Esc leaves': 'क्लिक करें या खींचें · Esc से बाहर',
    'Show me what you mean': 'दिखाएँ कि आप किसकी बात कर रहे हैं',
    'For example: click a button and ask “what is this for?”':
      'उदाहरण: किसी बटन पर क्लिक करें और पूछें “यह किस काम का है?”',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'दिखाने के लिए macOS में Mexerica की एक्सेसिबिलिटी चालू करें।',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'आप जो दिखाते हैं उसे देखने के लिए macOS में Mexerica की स्क्रीन रिकॉर्डिंग चालू करें।',
    'A password field is in use. Leave it, then point again.':
      'पासवर्ड फ़ील्ड इस्तेमाल में है। उससे बाहर आएँ, फिर दोबारा दिखाएँ।',
    'I do not look inside Mexerica. Click something in another app.':
      'मैं Mexerica के अंदर नहीं देखता। किसी दूसरे ऐप में क्लिक करें।',
    'This app or page is protected, so I do not look at it. Click another one.':
      'यह ऐप या पेज सुरक्षित है, इसलिए मैं इसे नहीं देखता। किसी और पर क्लिक करें।',
    'I could not see what you clicked. Try once more.':
      'आपने जिस पर क्लिक किया वह दिखा नहीं। एक बार और कोशिश करें।',
    'Open System Settings': 'सिस्टम सेटिंग्स खोलें',
  },
  bn: {
    'Point|do': 'দেখান',
    'Hold {keys} and click what you want.': '{keys} চেপে ধরে যা চান তাতে ক্লিক করুন।',
    'Hold {keys} and click what you want, or write below.':
      '{keys} চেপে ধরে যা চান তাতে ক্লিক করুন, বা নিচে লিখুন।',
    'Hold the keys and click what you want, or drag over an area.':
      'কীগুলো চেপে ধরে যা চান তাতে ক্লিক করুন, বা কোনো অংশের ওপর টানুন।',
    'Click what you want, or drag over an area. Esc leaves.':
      'যা চান তাতে ক্লিক করুন, বা কোনো অংশের ওপর টানুন। Esc চাপলে বেরিয়ে যাবে।',
    'Click or drag · Esc leaves': 'ক্লিক করুন বা টানুন · Esc চাপলে বেরিয়ে যাবে',
    'Show me what you mean': 'কীসের কথা বলছেন দেখান',
    'For example: click a button and ask “what is this for?”':
      'যেমন: একটি বোতামে ক্লিক করে জিজ্ঞেস করুন “এটা কীসের জন্য?”',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'দেখাতে হলে macOS-এ Mexerica-র অ্যাক্সেসিবিলিটি চালু করুন।',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'আপনি যা দেখান তা দেখতে macOS-এ Mexerica-র স্ক্রিন রেকর্ডিং চালু করুন।',
    'A password field is in use. Leave it, then point again.':
      'একটি পাসওয়ার্ড ঘর ব্যবহার হচ্ছে। সেখান থেকে বেরিয়ে আবার দেখান।',
    'I do not look inside Mexerica. Click something in another app.':
      'আমি Mexerica-র ভেতরে দেখি না। অন্য অ্যাপে কিছুতে ক্লিক করুন।',
    'This app or page is protected, so I do not look at it. Click another one.':
      'এই অ্যাপ বা পেজ সুরক্ষিত, তাই আমি দেখি না। অন্য কিছুতে ক্লিক করুন।',
    'I could not see what you clicked. Try once more.':
      'কোথায় ক্লিক করেছেন দেখতে পাইনি। আরেকবার চেষ্টা করুন।',
    'Open System Settings': 'সিস্টেম সেটিংস খুলুন',
  },
  ur: {
    'Point|do': 'دکھائیں',
    'Hold {keys} and click what you want.': '{keys} دبائے رکھیں اور جو چاہیے اس پر کلک کریں۔',
    'Hold {keys} and click what you want, or write below.':
      '{keys} دبائے رکھیں اور جو چاہیے اس پر کلک کریں، یا نیچے لکھیں۔',
    'Hold the keys and click what you want, or drag over an area.':
      'کلیدیں دبائے رکھیں اور جو چاہیے اس پر کلک کریں، یا کسی حصے پر گھسیٹیں۔',
    'Click what you want, or drag over an area. Esc leaves.':
      'جو چاہیے اس پر کلک کریں، یا کسی حصے پر گھسیٹیں۔ Esc سے باہر نکلیں۔',
    'Click or drag · Esc leaves': 'کلک کریں یا گھسیٹیں · Esc سے باہر',
    'Show me what you mean': 'دکھائیں آپ کس کی بات کر رہے ہیں',
    'For example: click a button and ask “what is this for?”':
      'مثلاً: کسی بٹن پر کلک کریں اور پوچھیں “یہ کس لیے ہے؟”',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'اشارہ کرنے کے لیے macOS میں Mexerica کی ایکسیسبیلٹی آن کریں۔',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'آپ جو دکھائیں اسے دیکھنے کے لیے macOS میں Mexerica کی اسکرین ریکارڈنگ آن کریں۔',
    'A password field is in use. Leave it, then point again.':
      'پاس ورڈ کا خانہ استعمال میں ہے۔ اس سے باہر آئیں، پھر دوبارہ دکھائیں۔',
    'I do not look inside Mexerica. Click something in another app.':
      'میں Mexerica کے اندر نہیں دیکھتا۔ کسی اور ایپ میں کلک کریں۔',
    'This app or page is protected, so I do not look at it. Click another one.':
      'یہ ایپ یا صفحہ محفوظ ہے، اس لیے میں اسے نہیں دیکھتا۔ کسی اور پر کلک کریں۔',
    'I could not see what you clicked. Try once more.':
      'آپ نے جہاں کلک کیا وہ نظر نہیں آیا۔ ایک بار پھر کوشش کریں۔',
    'Open System Settings': 'سسٹم ترتیبات کھولیں',
  },
  gn: {
    'Point|do': 'Hechauka',
    'Hold {keys} and click what you want.': 'Ejopy {keys} ha eklikea pe reipotávare.',
    'Hold {keys} and click what you want, or write below.':
      'Ejopy {keys} ha eklikea pe reipotávare, térã ehai iguýpe.',
    'Hold the keys and click what you want, or drag over an area.':
      'Ejopy umi tekla ha eklikea pe reipotávare, térã embotyryry peteĩ vore ári.',
    'Click what you want, or drag over an area. Esc leaves.':
      'Eklikea pe reipotávare, térã embotyryry peteĩ vore ári. Esc osẽ hag̃ua.',
    'Click or drag · Esc leaves': 'Eklikea térã embotyryry · Esc osẽ hag̃ua',
    'Show me what you mean': 'Ehechauka chéve mba’épa ere',
    'For example: click a button and ask “what is this for?”':
      'Techapyrã: eklikea peteĩ votõ ha eporandu “mba’erãpa kóva?”',
    'To point, turn on Accessibility for Mexerica in macOS.':
      'Rehechauka hag̃ua, emyandy Accesibilidad Mexerica-pe g̃uarã macOS-pe.',
    'To see what you point at, turn on Screen Recording for Mexerica in macOS.':
      'Ahecha hag̃ua rehechaukáva, emyandy Grabación de pantalla Mexerica-pe g̃uarã macOS-pe.',
    'A password field is in use. Leave it, then point again.':
      'Ojeporu hína peteĩ ñe’ẽñemi kora. Esẽ chugui ha ehechauka jey.',
    'I do not look inside Mexerica. Click something in another app.':
      'Nama’ẽi Mexerica ryepýpe. Eklikea ambue tembiporu’ípe.',
    'This app or page is protected, so I do not look at it. Click another one.':
      'Ko tembiporu’i térã kuatiarogue oñemo’ã, upévare nama’ẽi. Eklikea ambuépe.',
    'I could not see what you clicked. Try once more.':
      'Ndaikatúi ahecha moõpa reklikea. Eñeha’ã peteĩ jeyve.',
    'Open System Settings': 'Eipe’a Sistema Ñemohenda',
  },
}
