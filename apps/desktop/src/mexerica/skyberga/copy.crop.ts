/* eslint-disable max-lines, sonarjs/no-hardcoded-passwords -- One table per app language; field names, not secrets. */
// The crop of what the person pointed at, its card and how it ends, in the other app locales.
// Portuguese is in copy.hud.ts.
import type { Locale } from '../../i18n/languages.ts'

type CropKey =
  | 'Check before sending'
  | 'You pointed at “{target}”.'
  | 'You pointed at an area of the screen.'
  | 'Your question'
  | 'What do you want to know about this?'
  | 'Send with the crop'
  | 'Text only'
  | 'This is protected'
  | 'This is protected. I captured nothing.'
  | 'A password field is in focus. I captured nothing.'
  | 'Crop of what you pointed at, with the covered parts hidden'
  | 'Loading the crop…'
  | 'I could not show the crop. What you cannot see is not sent.'
  | 'It only goes to {name} if you send it.'
  | '1 part covered.'
  | '{n} parts covered.'
  | 'Erased in {n} s'
  | 'The crop expired and was erased. Nothing was sent.'
  | 'The crop was not sent. Your question is in the box below.'
  | 'The crop was not sent.'
  | 'Discard'

export const CROP_LOCALES: Record<Exclude<Locale, 'en' | 'pt-BR'>, Record<CropKey, string>> = {
  'pt-PT': {
    'Check before sending': 'Confira antes de enviar',
    'You pointed at “{target}”.': 'Apontou para “{target}”.',
    'You pointed at an area of the screen.': 'Apontou para uma área do ecrã.',
    'Your question': 'A sua pergunta',
    'What do you want to know about this?': 'O que quer saber sobre isto?',
    'Send with the crop': 'Enviar com o recorte',
    'Text only': 'Só o texto',
    'This is protected': 'Isto está protegido',
    'This is protected. I captured nothing.': 'Isto está protegido. Não capturei nada.',
    'A password field is in focus. I captured nothing.':
      'Há um campo de palavra-passe em foco. Não capturei nada.',
    'Crop of what you pointed at, with the covered parts hidden':
      'Recorte do que apontou, com as partes tapadas escondidas',
    'Loading the crop…': 'A carregar o recorte…',
    'I could not show the crop. What you cannot see is not sent.':
      'Não consegui mostrar o recorte. O que não consegue ver não é enviado.',
    'It only goes to {name} if you send it.': 'Só vai para {name} se enviar.',
    '1 part covered.': '1 parte tapada.',
    '{n} parts covered.': '{n} partes tapadas.',
    'Erased in {n} s': 'Apagado dentro de {n} s',
    'The crop expired and was erased. Nothing was sent.':
      'O recorte expirou e foi apagado. Nada foi enviado.',
    'The crop was not sent. Your question is in the box below.':
      'O recorte não foi enviado. A sua pergunta está na caixa abaixo.',
    'The crop was not sent.': 'O recorte não foi enviado.',
    Discard: 'Descartar',
  },
  es: {
    'Check before sending': 'Revisa antes de enviar',
    'You pointed at “{target}”.': 'Señalaste “{target}”.',
    'You pointed at an area of the screen.': 'Señalaste un área de la pantalla.',
    'Your question': 'Tu pregunta',
    'What do you want to know about this?': '¿Qué quieres saber sobre esto?',
    'Send with the crop': 'Enviar con el recorte',
    'Text only': 'Solo el texto',
    'This is protected': 'Esto está protegido',
    'This is protected. I captured nothing.': 'Esto está protegido. No capturé nada.',
    'A password field is in focus. I captured nothing.':
      'Hay un campo de contraseña activo. No capturé nada.',
    'Crop of what you pointed at, with the covered parts hidden':
      'Recorte de lo que señalaste, con las partes cubiertas ocultas',
    'Loading the crop…': 'Cargando el recorte…',
    'I could not show the crop. What you cannot see is not sent.':
      'No pude mostrar el recorte. Lo que no puedes ver no se envía.',
    'It only goes to {name} if you send it.': 'Solo llega a {name} si lo envías.',
    '1 part covered.': '1 parte cubierta.',
    '{n} parts covered.': '{n} partes cubiertas.',
    'Erased in {n} s': 'Se borra en {n} s',
    'The crop expired and was erased. Nothing was sent.':
      'El recorte caducó y se borró. No se envió nada.',
    'The crop was not sent. Your question is in the box below.':
      'El recorte no se envió. Tu pregunta está en el cuadro de abajo.',
    'The crop was not sent.': 'El recorte no se envió.',
    Discard: 'Descartar',
  },
  'es-AR': {
    'Check before sending': 'Revisá antes de enviar',
    'You pointed at “{target}”.': 'Señalaste “{target}”.',
    'You pointed at an area of the screen.': 'Señalaste un área de la pantalla.',
    'Your question': 'Tu pregunta',
    'What do you want to know about this?': '¿Qué querés saber sobre esto?',
    'Send with the crop': 'Enviar con el recorte',
    'Text only': 'Solo el texto',
    'This is protected': 'Esto está protegido',
    'This is protected. I captured nothing.': 'Esto está protegido. No capturé nada.',
    'A password field is in focus. I captured nothing.':
      'Hay un campo de contraseña activo. No capturé nada.',
    'Crop of what you pointed at, with the covered parts hidden':
      'Recorte de lo que señalaste, con las partes tapadas ocultas',
    'Loading the crop…': 'Cargando el recorte…',
    'I could not show the crop. What you cannot see is not sent.':
      'No pude mostrar el recorte. Lo que no podés ver no se envía.',
    'It only goes to {name} if you send it.': 'Solo le llega a {name} si lo enviás.',
    '1 part covered.': '1 parte tapada.',
    '{n} parts covered.': '{n} partes tapadas.',
    'Erased in {n} s': 'Se borra en {n} s',
    'The crop expired and was erased. Nothing was sent.':
      'El recorte venció y se borró. No se envió nada.',
    'The crop was not sent. Your question is in the box below.':
      'El recorte no se envió. Tu pregunta está en el cuadro de abajo.',
    'The crop was not sent.': 'El recorte no se envió.',
    Discard: 'Descartar',
  },
  fr: {
    'Check before sending': 'Vérifiez avant d’envoyer',
    'You pointed at “{target}”.': 'Vous avez montré « {target} ».',
    'You pointed at an area of the screen.': 'Vous avez montré une zone de l’écran.',
    'Your question': 'Votre question',
    'What do you want to know about this?': 'Que voulez-vous savoir à ce sujet ?',
    'Send with the crop': 'Envoyer avec l’extrait',
    'Text only': 'Texte seul',
    'This is protected': 'Ceci est protégé',
    'This is protected. I captured nothing.': 'Ceci est protégé. Je n’ai rien capturé.',
    'A password field is in focus. I captured nothing.':
      'Un champ de mot de passe est actif. Je n’ai rien capturé.',
    'Crop of what you pointed at, with the covered parts hidden':
      'Extrait de ce que vous avez montré, avec les parties couvertes masquées',
    'Loading the crop…': 'Chargement de l’extrait…',
    'I could not show the crop. What you cannot see is not sent.':
      'Je n’ai pas pu afficher l’extrait. Ce que vous ne voyez pas n’est pas envoyé.',
    'It only goes to {name} if you send it.': 'Il ne va à {name} que si vous l’envoyez.',
    '1 part covered.': '1 partie couverte.',
    '{n} parts covered.': '{n} parties couvertes.',
    'Erased in {n} s': 'Effacé dans {n} s',
    'The crop expired and was erased. Nothing was sent.':
      'L’extrait a expiré et a été effacé. Rien n’a été envoyé.',
    'The crop was not sent. Your question is in the box below.':
      'L’extrait n’a pas été envoyé. Votre question est dans le champ ci-dessous.',
    'The crop was not sent.': 'L’extrait n’a pas été envoyé.',
    Discard: 'Abandonner',
  },
  it: {
    'Check before sending': 'Controlla prima di inviare',
    'You pointed at “{target}”.': 'Hai indicato “{target}”.',
    'You pointed at an area of the screen.': 'Hai indicato un’area dello schermo.',
    'Your question': 'La tua domanda',
    'What do you want to know about this?': 'Che cosa vuoi sapere su questo?',
    'Send with the crop': 'Invia con il ritaglio',
    'Text only': 'Solo testo',
    'This is protected': 'Questo è protetto',
    'This is protected. I captured nothing.': 'Questo è protetto. Non ho catturato nulla.',
    'A password field is in focus. I captured nothing.':
      'È attivo un campo password. Non ho catturato nulla.',
    'Crop of what you pointed at, with the covered parts hidden':
      'Ritaglio di ciò che hai indicato, con le parti coperte nascoste',
    'Loading the crop…': 'Caricamento del ritaglio…',
    'I could not show the crop. What you cannot see is not sent.':
      'Non sono riuscita a mostrare il ritaglio. Ciò che non puoi vedere non viene inviato.',
    'It only goes to {name} if you send it.': 'Arriva a {name} solo se lo invii.',
    '1 part covered.': '1 parte coperta.',
    '{n} parts covered.': '{n} parti coperte.',
    'Erased in {n} s': 'Eliminato tra {n} s',
    'The crop expired and was erased. Nothing was sent.':
      'Il ritaglio è scaduto ed è stato eliminato. Non è stato inviato nulla.',
    'The crop was not sent. Your question is in the box below.':
      'Il ritaglio non è stato inviato. La tua domanda è nella casella qui sotto.',
    'The crop was not sent.': 'Il ritaglio non è stato inviato.',
    Discard: 'Scarta',
  },
  de: {
    'Check before sending': 'Vor dem Senden prüfen',
    'You pointed at “{target}”.': 'Du hast auf „{target}“ gezeigt.',
    'You pointed at an area of the screen.': 'Du hast auf einen Bereich des Bildschirms gezeigt.',
    'Your question': 'Deine Frage',
    'What do you want to know about this?': 'Was möchtest du darüber wissen?',
    'Send with the crop': 'Mit Ausschnitt senden',
    'Text only': 'Nur Text',
    'This is protected': 'Das ist geschützt',
    'This is protected. I captured nothing.': 'Das ist geschützt. Ich habe nichts aufgenommen.',
    'A password field is in focus. I captured nothing.':
      'Ein Passwortfeld ist aktiv. Ich habe nichts aufgenommen.',
    'Crop of what you pointed at, with the covered parts hidden':
      'Ausschnitt dessen, worauf du gezeigt hast, mit verdeckten Teilen',
    'Loading the crop…': 'Ausschnitt wird geladen…',
    'I could not show the crop. What you cannot see is not sent.':
      'Ich konnte den Ausschnitt nicht anzeigen. Was du nicht sehen kannst, wird nicht gesendet.',
    'It only goes to {name} if you send it.': 'Er geht nur an {name}, wenn du ihn sendest.',
    '1 part covered.': '1 Teil verdeckt.',
    '{n} parts covered.': '{n} Teile verdeckt.',
    'Erased in {n} s': 'Wird in {n} s gelöscht',
    'The crop expired and was erased. Nothing was sent.':
      'Der Ausschnitt ist abgelaufen und wurde gelöscht. Es wurde nichts gesendet.',
    'The crop was not sent. Your question is in the box below.':
      'Der Ausschnitt wurde nicht gesendet. Deine Frage steht im Feld unten.',
    'The crop was not sent.': 'Der Ausschnitt wurde nicht gesendet.',
    Discard: 'Verwerfen',
  },
  pl: {
    'Check before sending': 'Sprawdź przed wysłaniem',
    'You pointed at “{target}”.': 'Wskazano „{target}”.',
    'You pointed at an area of the screen.': 'Wskazano obszar ekranu.',
    'Your question': 'Twoje pytanie',
    'What do you want to know about this?': 'Co chcesz o tym wiedzieć?',
    'Send with the crop': 'Wyślij z wycinkiem',
    'Text only': 'Tylko tekst',
    'This is protected': 'To jest chronione',
    'This is protected. I captured nothing.': 'To jest chronione. Niczego nie przechwyciłam.',
    'A password field is in focus. I captured nothing.':
      'Aktywne jest pole hasła. Niczego nie przechwyciłam.',
    'Crop of what you pointed at, with the covered parts hidden':
      'Wycinek wskazanego miejsca z ukrytymi zakrytymi częściami',
    'Loading the crop…': 'Wczytywanie wycinka…',
    'I could not show the crop. What you cannot see is not sent.':
      'Nie udało mi się pokazać wycinka. To, czego nie widzisz, nie zostanie wysłane.',
    'It only goes to {name} if you send it.': 'Trafi do {name} tylko wtedy, gdy go wyślesz.',
    '1 part covered.': 'Zakryte części: 1.',
    '{n} parts covered.': 'Zakryte części: {n}.',
    'Erased in {n} s': 'Usunięcie za {n} s',
    'The crop expired and was erased. Nothing was sent.':
      'Wycinek wygasł i został usunięty. Nic nie wysłano.',
    'The crop was not sent. Your question is in the box below.':
      'Wycinek nie został wysłany. Twoje pytanie jest w polu poniżej.',
    'The crop was not sent.': 'Wycinek nie został wysłany.',
    Discard: 'Odrzuć',
  },
  ru: {
    'Check before sending': 'Проверьте перед отправкой',
    'You pointed at “{target}”.': 'Вы указали на «{target}».',
    'You pointed at an area of the screen.': 'Вы указали на область экрана.',
    'Your question': 'Ваш вопрос',
    'What do you want to know about this?': 'Что вы хотите об этом узнать?',
    'Send with the crop': 'Отправить с фрагментом',
    'Text only': 'Только текст',
    'This is protected': 'Это защищено',
    'This is protected. I captured nothing.': 'Это защищено. Снимок не сделан.',
    'A password field is in focus. I captured nothing.': 'Активно поле пароля. Снимок не сделан.',
    'Crop of what you pointed at, with the covered parts hidden':
      'Фрагмент того, на что вы указали; закрытые части скрыты',
    'Loading the crop…': 'Фрагмент загружается…',
    'I could not show the crop. What you cannot see is not sent.':
      'Не удалось показать фрагмент. То, чего вы не видите, не отправляется.',
    'It only goes to {name} if you send it.': 'Получатель — {name}, и только если вы отправите.',
    '1 part covered.': 'Скрыто частей: 1.',
    '{n} parts covered.': 'Скрыто частей: {n}.',
    'Erased in {n} s': 'Удалится через {n} с',
    'The crop expired and was erased. Nothing was sent.':
      'Срок фрагмента истёк, он удалён. Ничего не отправлено.',
    'The crop was not sent. Your question is in the box below.':
      'Фрагмент не отправлен. Ваш вопрос — в поле ниже.',
    'The crop was not sent.': 'Фрагмент не отправлен.',
    Discard: 'Удалить',
  },
  uk: {
    'Check before sending': 'Перевірте перед надсиланням',
    'You pointed at “{target}”.': 'Ви вказали на «{target}».',
    'You pointed at an area of the screen.': 'Ви вказали на область екрана.',
    'Your question': 'Ваше запитання',
    'What do you want to know about this?': 'Що ви хочете про це дізнатися?',
    'Send with the crop': 'Надіслати з фрагментом',
    'Text only': 'Лише текст',
    'This is protected': 'Це захищено',
    'This is protected. I captured nothing.': 'Це захищено. Знімок не зроблено.',
    'A password field is in focus. I captured nothing.': 'Активне поле пароля. Знімок не зроблено.',
    'Crop of what you pointed at, with the covered parts hidden':
      'Фрагмент того, на що ви вказали; закриті частини приховано',
    'Loading the crop…': 'Фрагмент завантажується…',
    'I could not show the crop. What you cannot see is not sent.':
      'Не вдалося показати фрагмент. Те, чого ви не бачите, не надсилається.',
    'It only goes to {name} if you send it.': 'Отримувач — {name}, і лише якщо ви надішлете.',
    '1 part covered.': 'Приховано частин: 1.',
    '{n} parts covered.': 'Приховано частин: {n}.',
    'Erased in {n} s': 'Видалиться через {n} с',
    'The crop expired and was erased. Nothing was sent.':
      'Термін фрагмента минув, його видалено. Нічого не надіслано.',
    'The crop was not sent. Your question is in the box below.':
      'Фрагмент не надіслано. Ваше запитання — у полі нижче.',
    'The crop was not sent.': 'Фрагмент не надіслано.',
    Discard: 'Видалити',
  },
  'zh-CN': {
    'Check before sending': '发送前请检查',
    'You pointed at “{target}”.': '你指向了“{target}”。',
    'You pointed at an area of the screen.': '你指向了屏幕上的一个区域。',
    'Your question': '你的问题',
    'What do you want to know about this?': '关于这个，你想知道什么？',
    'Send with the crop': '连同截图发送',
    'Text only': '仅发送文字',
    'This is protected': '这是受保护的内容',
    'This is protected. I captured nothing.': '这是受保护的内容。我没有截取任何内容。',
    'A password field is in focus. I captured nothing.':
      '密码输入框正在使用中。我没有截取任何内容。',
    'Crop of what you pointed at, with the covered parts hidden':
      '你所指内容的截图，被遮盖的部分已隐藏',
    'Loading the crop…': '正在加载截图…',
    'I could not show the crop. What you cannot see is not sent.':
      '无法显示截图。你看不到的内容不会发送。',
    'It only goes to {name} if you send it.': '只有你发送后，{name} 才会收到。',
    '1 part covered.': '已遮盖 1 处。',
    '{n} parts covered.': '已遮盖 {n} 处。',
    'Erased in {n} s': '{n} 秒后删除',
    'The crop expired and was erased. Nothing was sent.': '截图已过期并删除。没有发送任何内容。',
    'The crop was not sent. Your question is in the box below.':
      '截图未发送。你的问题在下方的输入框中。',
    'The crop was not sent.': '截图未发送。',
    Discard: '丢弃',
  },
  'zh-TW': {
    'Check before sending': '傳送前請檢查',
    'You pointed at “{target}”.': '你指向了「{target}」。',
    'You pointed at an area of the screen.': '你指向了螢幕上的一個區域。',
    'Your question': '你的問題',
    'What do you want to know about this?': '關於這個，你想知道什麼？',
    'Send with the crop': '連同截圖傳送',
    'Text only': '僅傳送文字',
    'This is protected': '這是受保護的內容',
    'This is protected. I captured nothing.': '這是受保護的內容。我沒有擷取任何內容。',
    'A password field is in focus. I captured nothing.': '密碼欄位正在使用中。我沒有擷取任何內容。',
    'Crop of what you pointed at, with the covered parts hidden':
      '你所指內容的截圖，被遮蓋的部分已隱藏',
    'Loading the crop…': '正在載入截圖…',
    'I could not show the crop. What you cannot see is not sent.':
      '無法顯示截圖。你看不到的內容不會傳送。',
    'It only goes to {name} if you send it.': '只有你傳送後，{name} 才會收到。',
    '1 part covered.': '已遮蓋 1 處。',
    '{n} parts covered.': '已遮蓋 {n} 處。',
    'Erased in {n} s': '{n} 秒後刪除',
    'The crop expired and was erased. Nothing was sent.': '截圖已過期並刪除。沒有傳送任何內容。',
    'The crop was not sent. Your question is in the box below.':
      '截圖未傳送。你的問題在下方的輸入框中。',
    'The crop was not sent.': '截圖未傳送。',
    Discard: '捨棄',
  },
  ja: {
    'Check before sending': '送信前に確認してください',
    'You pointed at “{target}”.': '「{target}」を指しました。',
    'You pointed at an area of the screen.': '画面の範囲を指しました。',
    'Your question': '質問',
    'What do you want to know about this?': 'これについて何を知りたいですか？',
    'Send with the crop': '切り抜きを付けて送信',
    'Text only': 'テキストのみ',
    'This is protected': 'これは保護されています',
    'This is protected. I captured nothing.': 'これは保護されています。何も取り込んでいません。',
    'A password field is in focus. I captured nothing.':
      'パスワード欄が選択されています。何も取り込んでいません。',
    'Crop of what you pointed at, with the covered parts hidden':
      '指した部分の切り抜き。隠した部分は見えません',
    'Loading the crop…': '切り抜きを読み込み中…',
    'I could not show the crop. What you cannot see is not sent.':
      '切り抜きを表示できませんでした。見えないものは送信されません。',
    'It only goes to {name} if you send it.': '送信した場合にだけ {name} に届きます。',
    '1 part covered.': '1 か所を隠しました。',
    '{n} parts covered.': '{n} か所を隠しました。',
    'Erased in {n} s': '{n} 秒後に消去',
    'The crop expired and was erased. Nothing was sent.':
      '切り抜きは期限切れになり、消去されました。何も送信されていません。',
    'The crop was not sent. Your question is in the box below.':
      '切り抜きは送信されませんでした。質問は下の欄にあります。',
    'The crop was not sent.': '切り抜きは送信されませんでした。',
    Discard: '破棄',
  },
  ko: {
    'Check before sending': '보내기 전에 확인하세요',
    'You pointed at “{target}”.': '“{target}”을(를) 가리켰습니다.',
    'You pointed at an area of the screen.': '화면의 한 영역을 가리켰습니다.',
    'Your question': '질문',
    'What do you want to know about this?': '이것에 대해 무엇을 알고 싶으세요?',
    'Send with the crop': '잘라낸 이미지와 함께 보내기',
    'Text only': '텍스트만',
    'This is protected': '보호된 항목입니다',
    'This is protected. I captured nothing.': '보호된 항목입니다. 아무것도 캡처하지 않았습니다.',
    'A password field is in focus. I captured nothing.':
      '비밀번호 입력란이 활성화되어 있습니다. 아무것도 캡처하지 않았습니다.',
    'Crop of what you pointed at, with the covered parts hidden':
      '가리킨 부분을 잘라낸 이미지이며 가린 부분은 보이지 않습니다',
    'Loading the crop…': '잘라낸 이미지를 불러오는 중…',
    'I could not show the crop. What you cannot see is not sent.':
      '잘라낸 이미지를 표시하지 못했습니다. 보이지 않는 내용은 전송되지 않습니다.',
    'It only goes to {name} if you send it.': '직접 보낼 때만 {name}에 전달됩니다.',
    '1 part covered.': '1곳을 가렸습니다.',
    '{n} parts covered.': '{n}곳을 가렸습니다.',
    'Erased in {n} s': '{n}초 후 삭제',
    'The crop expired and was erased. Nothing was sent.':
      '잘라낸 이미지가 만료되어 삭제되었습니다. 아무것도 전송되지 않았습니다.',
    'The crop was not sent. Your question is in the box below.':
      '잘라낸 이미지를 보내지 못했습니다. 질문은 아래 입력란에 있습니다.',
    'The crop was not sent.': '잘라낸 이미지를 보내지 못했습니다.',
    Discard: '버리기',
  },
  th: {
    'Check before sending': 'ตรวจสอบก่อนส่ง',
    'You pointed at “{target}”.': 'คุณชี้ที่ “{target}”',
    'You pointed at an area of the screen.': 'คุณชี้ที่พื้นที่หนึ่งบนหน้าจอ',
    'Your question': 'คำถามของคุณ',
    'What do you want to know about this?': 'คุณอยากรู้อะไรเกี่ยวกับสิ่งนี้',
    'Send with the crop': 'ส่งพร้อมภาพที่ตัด',
    'Text only': 'ข้อความเท่านั้น',
    'This is protected': 'สิ่งนี้ได้รับการป้องกัน',
    'This is protected. I captured nothing.': 'สิ่งนี้ได้รับการป้องกัน ฉันไม่ได้จับภาพอะไรเลย',
    'A password field is in focus. I captured nothing.':
      'กำลังใช้ช่องรหัสผ่านอยู่ ฉันไม่ได้จับภาพอะไรเลย',
    'Crop of what you pointed at, with the covered parts hidden':
      'ภาพที่ตัดจากสิ่งที่คุณชี้ โดยซ่อนส่วนที่ปิดไว้',
    'Loading the crop…': 'กำลังโหลดภาพที่ตัด…',
    'I could not show the crop. What you cannot see is not sent.':
      'แสดงภาพที่ตัดไม่ได้ สิ่งที่คุณมองไม่เห็นจะไม่ถูกส่ง',
    'It only goes to {name} if you send it.': 'จะไปถึง {name} ก็ต่อเมื่อคุณส่งเท่านั้น',
    '1 part covered.': 'ปิดไว้ 1 ส่วน',
    '{n} parts covered.': 'ปิดไว้ {n} ส่วน',
    'Erased in {n} s': 'จะลบใน {n} วินาที',
    'The crop expired and was erased. Nothing was sent.':
      'ภาพที่ตัดหมดเวลาและถูกลบแล้ว ไม่มีอะไรถูกส่ง',
    'The crop was not sent. Your question is in the box below.':
      'ภาพที่ตัดไม่ได้ถูกส่ง คำถามของคุณอยู่ในช่องด้านล่าง',
    'The crop was not sent.': 'ภาพที่ตัดไม่ได้ถูกส่ง',
    Discard: 'ทิ้ง',
  },
  id: {
    'Check before sending': 'Periksa sebelum mengirim',
    'You pointed at “{target}”.': 'Anda menunjuk “{target}”.',
    'You pointed at an area of the screen.': 'Anda menunjuk suatu area layar.',
    'Your question': 'Pertanyaan Anda',
    'What do you want to know about this?': 'Apa yang ingin Anda ketahui tentang ini?',
    'Send with the crop': 'Kirim dengan potongan gambar',
    'Text only': 'Teks saja',
    'This is protected': 'Ini dilindungi',
    'This is protected. I captured nothing.':
      'Ini dilindungi. Saya tidak mengambil gambar apa pun.',
    'A password field is in focus. I captured nothing.':
      'Kolom kata sandi sedang aktif. Saya tidak mengambil gambar apa pun.',
    'Crop of what you pointed at, with the covered parts hidden':
      'Potongan gambar dari yang Anda tunjuk, dengan bagian tertutup disembunyikan',
    'Loading the crop…': 'Memuat potongan gambar…',
    'I could not show the crop. What you cannot see is not sent.':
      'Saya tidak bisa menampilkan potongan gambar. Yang tidak bisa Anda lihat tidak dikirim.',
    'It only goes to {name} if you send it.': 'Hanya sampai ke {name} jika Anda mengirimnya.',
    '1 part covered.': '1 bagian ditutup.',
    '{n} parts covered.': '{n} bagian ditutup.',
    'Erased in {n} s': 'Dihapus dalam {n} dtk',
    'The crop expired and was erased. Nothing was sent.':
      'Potongan gambar kedaluwarsa dan dihapus. Tidak ada yang dikirim.',
    'The crop was not sent. Your question is in the box below.':
      'Potongan gambar tidak terkirim. Pertanyaan Anda ada di kotak di bawah.',
    'The crop was not sent.': 'Potongan gambar tidak terkirim.',
    Discard: 'Buang',
  },
  hi: {
    'Check before sending': 'भेजने से पहले जाँच लें',
    'You pointed at “{target}”.': 'आपने “{target}” की ओर इशारा किया।',
    'You pointed at an area of the screen.': 'आपने स्क्रीन के एक हिस्से की ओर इशारा किया।',
    'Your question': 'आपका सवाल',
    'What do you want to know about this?': 'आप इसके बारे में क्या जानना चाहते हैं?',
    'Send with the crop': 'कटे हुए चित्र के साथ भेजें',
    'Text only': 'सिर्फ़ टेक्स्ट',
    'This is protected': 'यह सुरक्षित है',
    'This is protected. I captured nothing.': 'यह सुरक्षित है। मैंने कुछ भी कैप्चर नहीं किया।',
    'A password field is in focus. I captured nothing.':
      'पासवर्ड फ़ील्ड सक्रिय है। मैंने कुछ भी कैप्चर नहीं किया।',
    'Crop of what you pointed at, with the covered parts hidden':
      'आपने जिसकी ओर इशारा किया उसका कटा हुआ चित्र, ढके हिस्से छिपे हुए',
    'Loading the crop…': 'कटा हुआ चित्र लोड हो रहा है…',
    'I could not show the crop. What you cannot see is not sent.':
      'कटा हुआ चित्र दिखाया नहीं जा सका। जो आपको नहीं दिखता, वह भेजा नहीं जाता।',
    'It only goes to {name} if you send it.': 'यह {name} तक तभी जाएगा जब आप भेजेंगे।',
    '1 part covered.': '1 हिस्सा ढका है।',
    '{n} parts covered.': '{n} हिस्से ढके हैं।',
    'Erased in {n} s': '{n} सेकंड में मिट जाएगा',
    'The crop expired and was erased. Nothing was sent.':
      'कटे हुए चित्र का समय खत्म हुआ और उसे मिटा दिया गया। कुछ भी नहीं भेजा गया।',
    'The crop was not sent. Your question is in the box below.':
      'कटा हुआ चित्र नहीं भेजा गया। आपका सवाल नीचे के बॉक्स में है।',
    'The crop was not sent.': 'कटा हुआ चित्र नहीं भेजा गया।',
    Discard: 'हटाएँ',
  },
  bn: {
    'Check before sending': 'পাঠানোর আগে দেখে নিন',
    'You pointed at “{target}”.': 'আপনি “{target}” দেখিয়েছেন।',
    'You pointed at an area of the screen.': 'আপনি স্ক্রিনের একটি অংশ দেখিয়েছেন।',
    'Your question': 'আপনার প্রশ্ন',
    'What do you want to know about this?': 'এটি সম্পর্কে আপনি কী জানতে চান?',
    'Send with the crop': 'কাটা ছবিসহ পাঠান',
    'Text only': 'শুধু লেখা',
    'This is protected': 'এটি সুরক্ষিত',
    'This is protected. I captured nothing.': 'এটি সুরক্ষিত। আমি কিছুই ক্যাপচার করিনি।',
    'A password field is in focus. I captured nothing.':
      'একটি পাসওয়ার্ড ঘর সক্রিয় আছে। আমি কিছুই ক্যাপচার করিনি।',
    'Crop of what you pointed at, with the covered parts hidden':
      'আপনি যা দেখিয়েছেন তার কাটা ছবি, ঢাকা অংশগুলো লুকানো',
    'Loading the crop…': 'কাটা ছবি লোড হচ্ছে…',
    'I could not show the crop. What you cannot see is not sent.':
      'কাটা ছবি দেখানো গেল না। আপনি যা দেখতে পাচ্ছেন না তা পাঠানো হয় না।',
    'It only goes to {name} if you send it.': 'আপনি পাঠালে তবেই এটি {name}-এর কাছে যাবে।',
    '1 part covered.': '1টি অংশ ঢাকা।',
    '{n} parts covered.': '{n}টি অংশ ঢাকা।',
    'Erased in {n} s': '{n} সেকেন্ডে মুছে যাবে',
    'The crop expired and was erased. Nothing was sent.':
      'কাটা ছবির সময় শেষ, তাই মুছে ফেলা হয়েছে। কিছুই পাঠানো হয়নি।',
    'The crop was not sent. Your question is in the box below.':
      'কাটা ছবি পাঠানো হয়নি। আপনার প্রশ্ন নিচের ঘরে আছে।',
    'The crop was not sent.': 'কাটা ছবি পাঠানো হয়নি।',
    Discard: 'বাতিল করুন',
  },
  ur: {
    'Check before sending': 'بھیجنے سے پہلے دیکھ لیں',
    'You pointed at “{target}”.': 'آپ نے “{target}” کی طرف اشارہ کیا۔',
    'You pointed at an area of the screen.': 'آپ نے اسکرین کے ایک حصے کی طرف اشارہ کیا۔',
    'Your question': 'آپ کا سوال',
    'What do you want to know about this?': 'آپ اس کے بارے میں کیا جاننا چاہتے ہیں؟',
    'Send with the crop': 'کٹی ہوئی تصویر کے ساتھ بھیجیں',
    'Text only': 'صرف متن',
    'This is protected': 'یہ محفوظ ہے',
    'This is protected. I captured nothing.': 'یہ محفوظ ہے۔ میں نے کچھ بھی کیپچر نہیں کیا۔',
    'A password field is in focus. I captured nothing.':
      'پاس ورڈ کا خانہ فعال ہے۔ میں نے کچھ بھی کیپچر نہیں کیا۔',
    'Crop of what you pointed at, with the covered parts hidden':
      'جس کی طرف آپ نے اشارہ کیا اس کی کٹی ہوئی تصویر، ڈھکے حصے چھپے ہوئے',
    'Loading the crop…': 'کٹی ہوئی تصویر لوڈ ہو رہی ہے…',
    'I could not show the crop. What you cannot see is not sent.':
      'کٹی ہوئی تصویر دکھائی نہیں جا سکی۔ جو آپ کو نظر نہیں آتا وہ نہیں بھیجا جاتا۔',
    'It only goes to {name} if you send it.': 'یہ {name} تک تبھی جائے گی جب آپ بھیجیں گے۔',
    '1 part covered.': '1 حصہ ڈھکا ہوا ہے۔',
    '{n} parts covered.': '{n} حصے ڈھکے ہوئے ہیں۔',
    'Erased in {n} s': '{n} سیکنڈ میں مٹ جائے گی',
    'The crop expired and was erased. Nothing was sent.':
      'کٹی ہوئی تصویر کا وقت ختم ہوا اور اسے مٹا دیا گیا۔ کچھ نہیں بھیجا گیا۔',
    'The crop was not sent. Your question is in the box below.':
      'کٹی ہوئی تصویر نہیں بھیجی گئی۔ آپ کا سوال نیچے کے خانے میں ہے۔',
    'The crop was not sent.': 'کٹی ہوئی تصویر نہیں بھیجی گئی۔',
    Discard: 'ہٹا دیں',
  },
  gn: {
    'Check before sending': 'Ehechajey emondo mboyve',
    'You pointed at “{target}”.': 'Rehechauka “{target}”.',
    'You pointed at an area of the screen.': 'Rehechauka peteĩ vore pantalla-pegua.',
    'Your question': 'Ne porandu',
    'What do you want to know about this?': 'Mba’épa reikuaase ko’ãvagui?',
    'Send with the crop': 'Emondo ta’anga vore ndive',
    'Text only': 'Moñe’ẽrã año',
    'This is protected': 'Kóva oñeñangareko hese',
    'This is protected. I captured nothing.': 'Kóva oñeñangareko hese. Ndajapyhýi mba’eve.',
    'A password field is in focus. I captured nothing.':
      'Oĩ peteĩ ñe’ẽñemi renda ojepurúva. Ndajapyhýi mba’eve.',
    'Crop of what you pointed at, with the covered parts hidden':
      'Pe rehechaukava’ekue ra’anga vore, umi oñemo’ãva ndojehechái',
    'Loading the crop…': 'Oñemyenyhẽ hína ta’anga vore…',
    'I could not show the crop. What you cannot see is not sent.':
      'Ndaikatúi ahechauka ta’anga vore. Pe nderehecháiva noñemondói.',
    'It only goes to {name} if you send it.': 'Oho {name}-pe remondóramo añoite.',
    '1 part covered.': '1 vore oñemo’ã.',
    '{n} parts covered.': '{n} vore oñemo’ã.',
    'Erased in {n} s': 'Oñembogue {n} s-pe',
    'The crop expired and was erased. Nothing was sent.':
      'Ta’anga vore opa ijára ha oñembogue. Noñemondói mba’eve.',
    'The crop was not sent. Your question is in the box below.':
      'Ta’anga vore noñemondói. Ne porandu oĩ pe káha iguýpe.',
    'The crop was not sent.': 'Ta’anga vore noñemondói.',
    Discard: 'Emboyke',
  },
}
