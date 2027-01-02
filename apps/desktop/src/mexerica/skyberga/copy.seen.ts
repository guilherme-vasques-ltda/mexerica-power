/* eslint-disable max-lines, sonarjs/no-hardcoded-passwords -- One table per app language; interface text, not secrets. */
// The words of the click on what has no name: the picture, the two questions and the switch.
import type { Locale } from '../../i18n/languages.ts'

export const SEEN_PT_BR = {
  'Send a picture of the window to the AI?': 'Mandar uma imagem da janela para a IA?',
  'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
    'O item que você pediu não tem nome, e só dá para achar vendo a janela. Uma imagem só da janela {app} vai para a IA desta conversa, o {service}.',
  'The AI program on your computer may keep the picture in its own history.':
    'O programa da IA no seu computador pode guardar a imagem no histórico dele.',
  'I will not ask again for this service. You can change it in Settings › Skyberga.':
    'Não pergunto de novo para este serviço. Você muda isso em Configurações › Skyberga.',
  'Don’t send|picture': 'Não mandar',
  'Send picture': 'Mandar imagem',
  'This button has no name. Press it?': 'Este botão não tem nome. Apertar?',
  'It may send, pay or delete. Check it first.': 'Ele pode enviar, pagar ou apagar. Confira antes.',
  'Don’t press|button': 'Não apertar',
  'Press|button': 'Apertar',
  'Click this spot?': 'Clicar neste ponto?',
  'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
    'Esta página é quase toda um desenho, e não consigo ler o que há nele. Confira antes.',
  'Don’t click|spot': 'Não clicar',
  'Click|spot': 'Clicar',
  'Where the click goes': 'Onde o clique vai cair',
  'Send a picture of the window to the AI': 'Mandar imagem da janela para a IA',
  'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
    'Quando um item não tem nome, a IA da conversa recebe uma imagem da janela para achar o lugar do clique. Senhas, bancos e apps protegidos ficam de fora. Só no Mac.',
} as const

export type SeenKey = keyof typeof SEEN_PT_BR

export const SEEN_LOCALES: Record<Exclude<Locale, 'en'>, Record<SeenKey, string>> = {
  'pt-BR': SEEN_PT_BR,
  'pt-PT': {
    'Send a picture of the window to the AI?': 'Enviar uma imagem da janela à IA?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'O item que pediu não tem nome, e só se encontra vendo a janela. Uma imagem apenas da janela {app} vai para a IA desta conversa, o {service}.',
    'The AI program on your computer may keep the picture in its own history.':
      'O programa da IA no seu computador pode guardar a imagem no histórico dele.',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'Não volto a perguntar para este serviço. Pode mudar isto em Definições › Skyberga.',
    'Don’t send|picture': 'Não enviar',
    'Send picture': 'Enviar imagem',
    'This button has no name. Press it?': 'Este botão não tem nome. Carregar?',
    'It may send, pay or delete. Check it first.': 'Pode enviar, pagar ou apagar. Confirme antes.',
    'Don’t press|button': 'Não carregar',
    'Press|button': 'Carregar',
    'Click this spot?': 'Clicar neste ponto?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'Esta página é quase toda um desenho, e não consigo ler o que está nele. Confirme antes.',
    'Don’t click|spot': 'Não clicar',
    'Click|spot': 'Clicar',
    'Where the click goes': 'Onde o clique vai cair',
    'Send a picture of the window to the AI': 'Enviar imagem da janela à IA',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'Quando um item não tem nome, a IA da conversa recebe uma imagem da janela para encontrar o lugar do clique. Palavras-passe, bancos e apps protegidas ficam de fora. Só no Mac.',
  },
  es: {
    'Send a picture of the window to the AI?': '¿Enviar una imagen de la ventana a la IA?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'Lo que pediste no tiene nombre y solo se encuentra viendo la ventana. Una imagen solo de la ventana {app} va a la IA de esta conversación, {service}.',
    'The AI program on your computer may keep the picture in its own history.':
      'El programa de la IA en tu ordenador puede guardar la imagen en su propio historial.',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'No volveré a preguntar para este servicio. Puedes cambiarlo en Ajustes › Skyberga.',
    'Don’t send|picture': 'No enviar',
    'Send picture': 'Enviar imagen',
    'This button has no name. Press it?': 'Este botón no tiene nombre. ¿Pulsarlo?',
    'It may send, pay or delete. Check it first.':
      'Puede enviar, pagar o borrar. Compruébalo antes.',
    'Don’t press|button': 'No pulsar',
    'Press|button': 'Pulsar',
    'Click this spot?': '¿Hacer clic en este punto?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'Esta página es casi toda un dibujo y no puedo leer lo que contiene. Compruébalo antes.',
    'Don’t click|spot': 'No hacer clic',
    'Click|spot': 'Hacer clic',
    'Where the click goes': 'Dónde va el clic',
    'Send a picture of the window to the AI': 'Enviar una imagen de la ventana a la IA',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'Cuando un elemento no tiene nombre, la IA de la conversación recibe una imagen de la ventana para encontrar dónde hacer clic. Las contraseñas, los bancos y las apps protegidas quedan fuera. Solo en Mac.',
  },
  'es-AR': {
    'Send a picture of the window to the AI?': '¿Enviar una imagen de la ventana a la IA?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'Lo que pediste no tiene nombre y solo se encuentra viendo la ventana. Una imagen solo de la ventana {app} va a la IA de esta conversación, {service}.',
    'The AI program on your computer may keep the picture in its own history.':
      'El programa de la IA en tu computadora puede guardar la imagen en su propio historial.',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'No vuelvo a preguntar para este servicio. Podés cambiarlo en Configuración › Skyberga.',
    'Don’t send|picture': 'No enviar',
    'Send picture': 'Enviar imagen',
    'This button has no name. Press it?': 'Este botón no tiene nombre. ¿Apretarlo?',
    'It may send, pay or delete. Check it first.': 'Puede enviar, pagar o borrar. Fijate antes.',
    'Don’t press|button': 'No apretar',
    'Press|button': 'Apretar',
    'Click this spot?': '¿Hacer clic en este punto?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'Esta página es casi toda un dibujo y no puedo leer lo que tiene. Fijate antes.',
    'Don’t click|spot': 'No hacer clic',
    'Click|spot': 'Hacer clic',
    'Where the click goes': 'Dónde va el clic',
    'Send a picture of the window to the AI': 'Enviar una imagen de la ventana a la IA',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'Cuando un elemento no tiene nombre, la IA de la conversación recibe una imagen de la ventana para encontrar dónde hacer clic. Las contraseñas, los bancos y las apps protegidas quedan afuera. Solo en Mac.',
  },
  fr: {
    'Send a picture of the window to the AI?': 'Envoyer une image de la fenêtre à l’IA ?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'Ce que vous avez demandé n’a pas de nom et ne se trouve qu’en voyant la fenêtre. Une image de la seule fenêtre {app} est envoyée à l’IA de cette conversation, {service}.',
    'The AI program on your computer may keep the picture in its own history.':
      'Le programme de l’IA sur votre ordinateur peut garder l’image dans son propre historique.',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'Je ne redemanderai pas pour ce service. Vous pouvez changer cela dans Réglages › Skyberga.',
    'Don’t send|picture': 'Ne pas envoyer',
    'Send picture': 'Envoyer l’image',
    'This button has no name. Press it?': 'Ce bouton n’a pas de nom. Appuyer dessus ?',
    'It may send, pay or delete. Check it first.':
      'Il peut envoyer, payer ou supprimer. Vérifiez d’abord.',
    'Don’t press|button': 'Ne pas appuyer',
    'Press|button': 'Appuyer',
    'Click this spot?': 'Cliquer à cet endroit ?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'Cette page est presque entièrement un dessin, et je ne peux pas lire ce qu’il contient. Vérifiez d’abord.',
    'Don’t click|spot': 'Ne pas cliquer',
    'Click|spot': 'Cliquer',
    'Where the click goes': 'L’endroit du clic',
    'Send a picture of the window to the AI': 'Envoyer une image de la fenêtre à l’IA',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'Quand un élément n’a pas de nom, l’IA de la conversation reçoit une image de la fenêtre pour trouver où cliquer. Les mots de passe, les banques et les apps protégées restent exclus. Sur Mac uniquement.',
  },
  it: {
    'Send a picture of the window to the AI?': 'Inviare un’immagine della finestra all’IA?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'Quello che hai chiesto non ha un nome e si trova solo guardando la finestra. Un’immagine della sola finestra {app} va all’IA di questa conversazione, {service}.',
    'The AI program on your computer may keep the picture in its own history.':
      'Il programma dell’IA sul tuo computer può conservare l’immagine nella sua cronologia.',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'Non lo chiederò più per questo servizio. Puoi cambiarlo in Impostazioni › Skyberga.',
    'Don’t send|picture': 'Non inviare',
    'Send picture': 'Invia immagine',
    'This button has no name. Press it?': 'Questo pulsante non ha un nome. Premerlo?',
    'It may send, pay or delete. Check it first.':
      'Può inviare, pagare o eliminare. Controlla prima.',
    'Don’t press|button': 'Non premere',
    'Press|button': 'Premi',
    'Click this spot?': 'Fare clic in questo punto?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'Questa pagina è quasi tutta un disegno e non riesco a leggere che cosa contiene. Controlla prima.',
    'Don’t click|spot': 'Non fare clic',
    'Click|spot': 'Fai clic',
    'Where the click goes': 'Dove va il clic',
    'Send a picture of the window to the AI': 'Invia un’immagine della finestra all’IA',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'Quando un elemento non ha un nome, l’IA della conversazione riceve un’immagine della finestra per trovare dove fare clic. Password, banche e app protette restano escluse. Solo su Mac.',
  },
  de: {
    'Send a picture of the window to the AI?': 'Ein Bild des Fensters an die KI senden?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'Was du möchtest, hat keinen Namen und ist nur im Fenster zu sehen. Ein Bild nur vom Fenster {app} geht an die KI dieser Unterhaltung, {service}.',
    'The AI program on your computer may keep the picture in its own history.':
      'Das KI-Programm auf deinem Computer kann das Bild in seinem eigenen Verlauf behalten.',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'Für diesen Dienst frage ich nicht noch einmal. Du kannst es unter Einstellungen › Skyberga ändern.',
    'Don’t send|picture': 'Nicht senden',
    'Send picture': 'Bild senden',
    'This button has no name. Press it?': 'Diese Taste hat keinen Namen. Drücken?',
    'It may send, pay or delete. Check it first.':
      'Sie kann senden, bezahlen oder löschen. Sieh vorher nach.',
    'Don’t press|button': 'Nicht drücken',
    'Press|button': 'Drücken',
    'Click this spot?': 'Auf diese Stelle klicken?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'Diese Seite ist fast ganz eine Zeichnung, und ich kann ihren Inhalt nicht lesen. Sieh vorher nach.',
    'Don’t click|spot': 'Nicht klicken',
    'Click|spot': 'Klicken',
    'Where the click goes': 'Die Stelle des Klicks',
    'Send a picture of the window to the AI': 'Ein Bild des Fensters an die KI senden',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'Wenn ein Element keinen Namen hat, bekommt die KI der Unterhaltung ein Bild des Fensters, um die Stelle für den Klick zu finden. Passwörter, Banken und geschützte Apps bleiben außen vor. Nur auf dem Mac.',
  },
  pl: {
    'Send a picture of the window to the AI?': 'Wysłać obraz okna do AI?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'To, o co prosisz, nie ma nazwy i da się to znaleźć tylko, patrząc na okno. Obraz samego okna {app} trafi do AI tej rozmowy: {service}.',
    'The AI program on your computer may keep the picture in its own history.':
      'Program AI na Twoim komputerze może zachować obraz w swojej historii.',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'Dla tej usługi nie zapytam ponownie. Możesz to zmienić w Ustawienia › Skyberga.',
    'Don’t send|picture': 'Nie wysyłaj',
    'Send picture': 'Wyślij obraz',
    'This button has no name. Press it?': 'Ten przycisk nie ma nazwy. Nacisnąć?',
    'It may send, pay or delete. Check it first.':
      'Może wysłać, zapłacić lub usunąć. Najpierw sprawdź.',
    'Don’t press|button': 'Nie naciskaj',
    'Press|button': 'Naciśnij',
    'Click this spot?': 'Kliknąć w tym miejscu?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'Ta strona to prawie w całości rysunek i nie mogę odczytać jego treści. Najpierw sprawdź.',
    'Don’t click|spot': 'Nie klikaj',
    'Click|spot': 'Kliknij',
    'Where the click goes': 'Miejsce kliknięcia',
    'Send a picture of the window to the AI': 'Wysyłaj obraz okna do AI',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'Gdy element nie ma nazwy, AI rozmowy dostaje obraz okna, aby znaleźć miejsce kliknięcia. Hasła, banki i chronione aplikacje są pomijane. Tylko na Macu.',
  },
  ru: {
    'Send a picture of the window to the AI?': 'Отправить изображение окна ИИ?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'У того, что вы просите, нет названия, и найти это можно, только видя окно. Изображение только окна {app} получит ИИ этого разговора: {service}.',
    'The AI program on your computer may keep the picture in its own history.':
      'Программа ИИ на вашем компьютере может сохранить изображение в своей истории.',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'Для этого сервиса я больше не спрошу. Изменить это можно в разделе Настройки › Skyberga.',
    'Don’t send|picture': 'Не отправлять',
    'Send picture': 'Отправить изображение',
    'This button has no name. Press it?': 'У этой кнопки нет названия. Нажать?',
    'It may send, pay or delete. Check it first.':
      'Она может отправить, оплатить или удалить. Сначала проверьте.',
    'Don’t press|button': 'Не нажимать',
    'Press|button': 'Нажать',
    'Click this spot?': 'Щёлкнуть в этом месте?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'Эта страница почти целиком рисунок, и я не могу прочитать, что на нём. Сначала проверьте.',
    'Don’t click|spot': 'Не щёлкать',
    'Click|spot': 'Щёлкнуть',
    'Where the click goes': 'Место щелчка',
    'Send a picture of the window to the AI': 'Отправлять изображение окна ИИ',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'Когда у элемента нет названия, ИИ разговора получает изображение окна, чтобы найти место щелчка. Пароли, банки и защищённые приложения не попадают. Только на Mac.',
  },
  uk: {
    'Send a picture of the window to the AI?': 'Надіслати зображення вікна ШІ?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'Те, що ви просите, не має назви, і знайти це можна, лише бачачи вікно. Зображення тільки вікна {app} отримає ШІ цієї розмови: {service}.',
    'The AI program on your computer may keep the picture in its own history.':
      'Програма ШІ на вашому комп’ютері може зберегти зображення у своїй історії.',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'Для цього сервісу я більше не питатиму. Змінити це можна в розділі Налаштування › Skyberga.',
    'Don’t send|picture': 'Не надсилати',
    'Send picture': 'Надіслати зображення',
    'This button has no name. Press it?': 'Ця кнопка не має назви. Натиснути?',
    'It may send, pay or delete. Check it first.':
      'Вона може надіслати, оплатити або видалити. Спершу перевірте.',
    'Don’t press|button': 'Не натискати',
    'Press|button': 'Натиснути',
    'Click this spot?': 'Клацнути в цьому місці?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'Ця сторінка майже вся є малюнком, і я не можу прочитати, що на ньому. Спершу перевірте.',
    'Don’t click|spot': 'Не клацати',
    'Click|spot': 'Клацнути',
    'Where the click goes': 'Місце клацання',
    'Send a picture of the window to the AI': 'Надсилати зображення вікна ШІ',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'Коли елемент не має назви, ШІ розмови отримує зображення вікна, щоб знайти місце клацання. Паролі, банки й захищені застосунки не потрапляють. Лише на Mac.',
  },
  id: {
    'Send a picture of the window to the AI?': 'Kirim gambar jendela ke AI?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'Yang Anda minta tidak punya nama dan hanya bisa ditemukan dengan melihat jendelanya. Gambar jendela {app} saja dikirim ke AI percakapan ini, {service}.',
    'The AI program on your computer may keep the picture in its own history.':
      'Program AI di komputer Anda dapat menyimpan gambar itu dalam riwayatnya sendiri.',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'Saya tidak akan bertanya lagi untuk layanan ini. Anda bisa mengubahnya di Pengaturan › Skyberga.',
    'Don’t send|picture': 'Jangan kirim',
    'Send picture': 'Kirim gambar',
    'This button has no name. Press it?': 'Tombol ini tidak punya nama. Tekan?',
    'It may send, pay or delete. Check it first.':
      'Tombol ini mungkin mengirim, membayar, atau menghapus. Periksa dulu.',
    'Don’t press|button': 'Jangan tekan',
    'Press|button': 'Tekan',
    'Click this spot?': 'Klik titik ini?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'Halaman ini hampir seluruhnya gambar, dan saya tidak bisa membaca isinya. Periksa dulu.',
    'Don’t click|spot': 'Jangan klik',
    'Click|spot': 'Klik',
    'Where the click goes': 'Tempat klik',
    'Send a picture of the window to the AI': 'Kirim gambar jendela ke AI',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'Saat sebuah item tidak punya nama, AI percakapan menerima gambar jendela untuk menemukan tempat klik. Kata sandi, bank, dan aplikasi yang dilindungi tidak disertakan. Hanya di Mac.',
  },
  ja: {
    'Send a picture of the window to the AI?': 'ウインドウの画像をAIに送りますか？',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'お探しの項目には名前がなく、ウインドウを見ないと見つけられません。{app}のウインドウだけの画像を、この会話のAI（{service}）に送ります。',
    'The AI program on your computer may keep the picture in its own history.':
      'お使いのコンピューターのAIプログラムが、画像を自分の履歴に残すことがあります。',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'このサービスについては次から確認しません。設定 › Skybergaで変更できます。',
    'Don’t send|picture': '送らない',
    'Send picture': '画像を送る',
    'This button has no name. Press it?': 'このボタンには名前がありません。押しますか？',
    'It may send, pay or delete. Check it first.':
      '送信、支払い、削除をするボタンかもしれません。先に確認してください。',
    'Don’t press|button': '押さない',
    'Press|button': '押す',
    'Click this spot?': 'この場所をクリックしますか？',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'このページはほとんどが絵で、中の内容を読み取れません。先に確認してください。',
    'Don’t click|spot': 'クリックしない',
    'Click|spot': 'クリック',
    'Where the click goes': 'クリックする場所',
    'Send a picture of the window to the AI': 'ウインドウの画像をAIに送る',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      '名前のない項目があるとき、クリックする場所を探すために会話のAIがウインドウの画像を受け取ります。パスワード、銀行、保護されたアプリは対象外です。Macのみ。',
  },
  ko: {
    'Send a picture of the window to the AI?': '창 이미지를 AI에 보낼까요?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      '요청한 항목에는 이름이 없어 창을 봐야만 찾을 수 있습니다. {app} 창만 담은 이미지를 이 대화의 AI({service})에 보냅니다.',
    'The AI program on your computer may keep the picture in its own history.':
      '컴퓨터의 AI 프로그램이 이미지를 자체 기록에 보관할 수 있습니다.',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      '이 서비스에 대해서는 다시 묻지 않습니다. 설정 › Skyberga에서 바꿀 수 있습니다.',
    'Don’t send|picture': '보내지 않기',
    'Send picture': '이미지 보내기',
    'This button has no name. Press it?': '이 버튼에는 이름이 없습니다. 누를까요?',
    'It may send, pay or delete. Check it first.':
      '보내기, 결제 또는 삭제 버튼일 수 있습니다. 먼저 확인하세요.',
    'Don’t press|button': '누르지 않기',
    'Press|button': '누르기',
    'Click this spot?': '이 지점을 클릭할까요?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      '이 페이지는 거의 전체가 그림이라 내용을 읽을 수 없습니다. 먼저 확인하세요.',
    'Don’t click|spot': '클릭하지 않기',
    'Click|spot': '클릭',
    'Where the click goes': '클릭할 위치',
    'Send a picture of the window to the AI': '창 이미지를 AI에 보내기',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      '항목에 이름이 없으면 대화의 AI가 클릭할 위치를 찾기 위해 창 이미지를 받습니다. 비밀번호, 은행, 보호된 앱은 제외됩니다. Mac 전용.',
  },
  'zh-CN': {
    'Send a picture of the window to the AI?': '把窗口图片发送给 AI？',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      '你要找的项目没有名称，只有看到窗口才能找到。只有{app}窗口的图片会发送给此对话的 AI：{service}。',
    'The AI program on your computer may keep the picture in its own history.':
      '你电脑上的 AI 程序可能会把图片保存在它自己的历史记录中。',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      '以后不会再为此服务询问。你可以在“设置 › Skyberga”中更改。',
    'Don’t send|picture': '不发送',
    'Send picture': '发送图片',
    'This button has no name. Press it?': '这个按钮没有名称。要按下吗？',
    'It may send, pay or delete. Check it first.': '它可能会发送、付款或删除。请先确认。',
    'Don’t press|button': '不按',
    'Press|button': '按下',
    'Click this spot?': '点击这个位置？',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      '这个页面几乎全是图像，我无法读取其中的内容。请先确认。',
    'Don’t click|spot': '不点击',
    'Click|spot': '点击',
    'Where the click goes': '点击的位置',
    'Send a picture of the window to the AI': '把窗口图片发送给 AI',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      '当项目没有名称时，对话的 AI 会收到窗口图片，以找到点击位置。密码、银行和受保护的应用除外。仅限 Mac。',
  },
  'zh-TW': {
    'Send a picture of the window to the AI?': '要把視窗圖片傳送給 AI 嗎？',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      '你要找的項目沒有名稱，只有看到視窗才能找到。只有{app}視窗的圖片會傳送給這個對話的 AI：{service}。',
    'The AI program on your computer may keep the picture in its own history.':
      '你電腦上的 AI 程式可能會把圖片保存在它自己的歷史記錄中。',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      '之後不會再為這項服務詢問。你可以在「設定 › Skyberga」中變更。',
    'Don’t send|picture': '不傳送',
    'Send picture': '傳送圖片',
    'This button has no name. Press it?': '這個按鈕沒有名稱。要按下嗎？',
    'It may send, pay or delete. Check it first.': '它可能會傳送、付款或刪除。請先確認。',
    'Don’t press|button': '不按',
    'Press|button': '按下',
    'Click this spot?': '要點按這個位置嗎？',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      '這個頁面幾乎全是圖像，我無法讀取其中的內容。請先確認。',
    'Don’t click|spot': '不點按',
    'Click|spot': '點按',
    'Where the click goes': '點按的位置',
    'Send a picture of the window to the AI': '把視窗圖片傳送給 AI',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      '當項目沒有名稱時，對話的 AI 會收到視窗圖片，以找到點按位置。密碼、銀行和受保護的 App 除外。僅限 Mac。',
  },
  th: {
    'Send a picture of the window to the AI?': 'ส่งภาพหน้าต่างให้ AI ไหม',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'สิ่งที่คุณขอไม่มีชื่อ และหาได้จากการดูหน้าต่างเท่านั้น ภาพเฉพาะหน้าต่าง {app} จะถูกส่งให้ AI ของการสนทนานี้ คือ {service}',
    'The AI program on your computer may keep the picture in its own history.':
      'โปรแกรม AI บนคอมพิวเตอร์ของคุณอาจเก็บภาพไว้ในประวัติของโปรแกรมเอง',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'จะไม่ถามอีกสำหรับบริการนี้ คุณเปลี่ยนได้ที่ การตั้งค่า › Skyberga',
    'Don’t send|picture': 'ไม่ส่ง',
    'Send picture': 'ส่งภาพ',
    'This button has no name. Press it?': 'ปุ่มนี้ไม่มีชื่อ จะกดไหม',
    'It may send, pay or delete. Check it first.': 'ปุ่มนี้อาจส่ง จ่ายเงิน หรือลบ โปรดตรวจสอบก่อน',
    'Don’t press|button': 'ไม่กด',
    'Press|button': 'กด',
    'Click this spot?': 'คลิกที่จุดนี้ไหม',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'หน้านี้เกือบทั้งหมดเป็นภาพวาด และอ่านสิ่งที่อยู่ข้างในไม่ได้ โปรดตรวจสอบก่อน',
    'Don’t click|spot': 'ไม่คลิก',
    'Click|spot': 'คลิก',
    'Where the click goes': 'ตำแหน่งที่จะคลิก',
    'Send a picture of the window to the AI': 'ส่งภาพหน้าต่างให้ AI',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'เมื่อรายการไม่มีชื่อ AI ของการสนทนาจะได้รับภาพหน้าต่างเพื่อหาตำแหน่งที่จะคลิก ไม่รวมรหัสผ่าน ธนาคาร และแอปที่ได้รับการปกป้อง เฉพาะบน Mac',
  },
  hi: {
    'Send a picture of the window to the AI?': 'विंडो की तस्वीर AI को भेजें?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'आपने जो माँगा है उसका कोई नाम नहीं है, और वह विंडो देखकर ही मिल सकता है। सिर्फ़ {app} विंडो की तस्वीर इस बातचीत के AI, {service}, को जाएगी।',
    'The AI program on your computer may keep the picture in its own history.':
      'आपके कंप्यूटर पर AI प्रोग्राम तस्वीर को अपने इतिहास में रख सकता है।',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'इस सेवा के लिए दोबारा नहीं पूछूँगा। इसे सेटिंग्स › Skyberga में बदल सकते हैं।',
    'Don’t send|picture': 'न भेजें',
    'Send picture': 'तस्वीर भेजें',
    'This button has no name. Press it?': 'इस बटन का कोई नाम नहीं है। दबाएँ?',
    'It may send, pay or delete. Check it first.':
      'यह भेज, भुगतान कर या मिटा सकता है। पहले जाँच लें।',
    'Don’t press|button': 'न दबाएँ',
    'Press|button': 'दबाएँ',
    'Click this spot?': 'इस जगह क्लिक करें?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'यह पेज लगभग पूरा एक चित्र है, और उसमें क्या है यह मैं पढ़ नहीं सकता। पहले जाँच लें।',
    'Don’t click|spot': 'क्लिक न करें',
    'Click|spot': 'क्लिक करें',
    'Where the click goes': 'क्लिक की जगह',
    'Send a picture of the window to the AI': 'विंडो की तस्वीर AI को भेजें',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'जब किसी चीज़ का नाम नहीं होता, तो क्लिक की जगह खोजने के लिए बातचीत के AI को विंडो की तस्वीर मिलती है। पासवर्ड, बैंक और सुरक्षित ऐप बाहर रहते हैं। सिर्फ़ Mac पर।',
  },
  bn: {
    'Send a picture of the window to the AI?': 'উইন্ডোর ছবি AI-কে পাঠাবেন?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'আপনি যা চেয়েছেন তার কোনো নাম নেই, আর উইন্ডো দেখেই শুধু তা খুঁজে পাওয়া যায়। শুধু {app} উইন্ডোর ছবি এই কথোপকথনের AI, {service}-এর কাছে যাবে।',
    'The AI program on your computer may keep the picture in its own history.':
      'আপনার কম্পিউটারের AI প্রোগ্রাম ছবিটি নিজের ইতিহাসে রাখতে পারে।',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'এই পরিষেবার জন্য আবার জিজ্ঞেস করব না। সেটিংস › Skyberga-তে এটি বদলাতে পারেন।',
    'Don’t send|picture': 'পাঠাবেন না',
    'Send picture': 'ছবি পাঠান',
    'This button has no name. Press it?': 'এই বোতামের কোনো নাম নেই। চাপবেন?',
    'It may send, pay or delete. Check it first.':
      'এটি পাঠাতে, টাকা দিতে বা মুছতে পারে। আগে দেখে নিন।',
    'Don’t press|button': 'চাপবেন না',
    'Press|button': 'চাপুন',
    'Click this spot?': 'এই জায়গায় ক্লিক করবেন?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'এই পাতার প্রায় পুরোটাই একটি ছবি, আর তাতে কী আছে আমি পড়তে পারছি না। আগে দেখে নিন।',
    'Don’t click|spot': 'ক্লিক করবেন না',
    'Click|spot': 'ক্লিক করুন',
    'Where the click goes': 'ক্লিকের জায়গা',
    'Send a picture of the window to the AI': 'উইন্ডোর ছবি AI-কে পাঠান',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'কোনো কিছুর নাম না থাকলে, ক্লিকের জায়গা খুঁজতে কথোপকথনের AI উইন্ডোর ছবি পায়। পাসওয়ার্ড, ব্যাংক ও সুরক্ষিত অ্যাপ বাদ থাকে। শুধু Mac-এ।',
  },
  ur: {
    'Send a picture of the window to the AI?': 'ونڈو کی تصویر AI کو بھیجیں؟',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'آپ نے جو مانگا ہے اس کا کوئی نام نہیں، اور وہ صرف ونڈو دیکھ کر ہی مل سکتا ہے۔ صرف {app} ونڈو کی تصویر اس گفتگو کے AI، {service}، کو جائے گی۔',
    'The AI program on your computer may keep the picture in its own history.':
      'آپ کے کمپیوٹر پر AI پروگرام تصویر کو اپنی ہسٹری میں رکھ سکتا ہے۔',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'اس سروس کے لیے دوبارہ نہیں پوچھوں گا۔ آپ اسے ترتیبات › Skyberga میں بدل سکتے ہیں۔',
    'Don’t send|picture': 'نہ بھیجیں',
    'Send picture': 'تصویر بھیجیں',
    'This button has no name. Press it?': 'اس بٹن کا کوئی نام نہیں۔ دبائیں؟',
    'It may send, pay or delete. Check it first.':
      'یہ بھیج، ادائیگی یا حذف کر سکتا ہے۔ پہلے دیکھ لیں۔',
    'Don’t press|button': 'نہ دبائیں',
    'Press|button': 'دبائیں',
    'Click this spot?': 'اس جگہ کلک کریں؟',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'یہ صفحہ تقریباً پورا ایک تصویر ہے، اور اس میں کیا ہے میں پڑھ نہیں سکتا۔ پہلے دیکھ لیں۔',
    'Don’t click|spot': 'کلک نہ کریں',
    'Click|spot': 'کلک کریں',
    'Where the click goes': 'کلک کی جگہ',
    'Send a picture of the window to the AI': 'ونڈو کی تصویر AI کو بھیجیں',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'جب کسی چیز کا نام نہ ہو تو کلک کی جگہ ڈھونڈنے کے لیے گفتگو کے AI کو ونڈو کی تصویر ملتی ہے۔ پاس ورڈ، بینک اور محفوظ ایپس شامل نہیں ہوتیں۔ صرف Mac پر۔',
  },
  gn: {
    'Send a picture of the window to the AI?': 'Emondose ventána ra’anga IA-pe?',
    'What you asked for has no name, and it can only be found by looking at the window. A picture of only the {app} window goes to the AI of this conversation, {service}.':
      'Pe ejeruréva ndorekói héra, ha ojejuhukuaa ventána jehecha rupi añoite. Ventána {app} ra’anga añoite oho ko ñemongeta IA-pe, {service}.',
    'The AI program on your computer may keep the picture in its own history.':
      'Pe programa IA rehegua ne computadora-pe ikatu oñongatu pe ta’anga iñhistorial-pe.',
    'I will not ask again for this service. You can change it in Settings › Skyberga.':
      'Naporandumo’ãvéima ko servicio-pe g̃uarã. Ikatu emoambue Ñemboheko › Skyberga-pe.',
    'Don’t send|picture': 'Ani emondo',
    'Send picture': 'Emondo ta’anga',
    'This button has no name. Press it?': 'Ko votõ ndorekói héra. Ejopysépa?',
    'It may send, pay or delete. Check it first.':
      'Ikatu omondo, ohepyme’ẽ térã ombogue. Ehecha raẽ.',
    'Don’t press|button': 'Ani ejopy',
    'Press|button': 'Ejopy',
    'Click this spot?': 'Ejopysépa ko hendápe?',
    'This page is almost all a drawing, and I cannot read what is in it. Check it first.':
      'Ko kuatiarogue haimete opavave ta’anga, ha ndaikatúi amoñe’ẽ oĩva ipype. Ehecha raẽ.',
    'Don’t click|spot': 'Ani ejopy',
    'Click|spot': 'Ejopy',
    'Where the click goes': 'Moõpa ojejopýta',
    'Send a picture of the window to the AI': 'Emondo ventána ra’anga IA-pe',
    'When an item has no name, the AI of the conversation gets a picture of the window to find where to click. Passwords, banks and protected apps stay out. Mac only.':
      'Peteĩ mba’e ndorekóiramo héra, ñemongeta IA ohupyty ventána ra’anga ojuhu hag̃ua moõpa ojejopýta. Ñe’ẽñemi, banco ha app oñeñangarekóva opyta okápe. Mac-pe añoite.',
  },
}
