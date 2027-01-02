// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines, sonarjs/no-hardcoded-passwords -- One table per app language; interface text, not secrets. */
// What the notes for apps say, in every app locale (English key).
import type { Locale } from '../../i18n/languages.ts'

export const NOTES_PT_BR = {
  'App notes': 'Notas por aplicativo',
  'New note': 'Nova nota',
  'Edit note': 'Editar nota',
  'Delete note': 'Apagar nota',
  'No notes': 'Nenhuma nota',
  'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
    'Diga como a Skyberga deve fazer em um aplicativo, como “assine assim” no Mail.',
  'The AI only gets the note of the app being used.':
    'A IA só recebe a nota do aplicativo que está em uso.',
  'I deleted the note for {app}': 'Apaguei a nota do {app}',
  'App|note': 'Aplicativo',
  'None chosen': 'Nenhum escolhido',
  'Choose app': 'Escolher aplicativo',
  'Change|note': 'Trocar',
  'What to do in it': 'O que fazer nele',
  'For example: sign “Best, Ana”': 'Por exemplo: assine “Abraço, Ana”',
  'It has a password or a code. Take that part out to save.':
    'Tem uma senha ou um código aqui. Tire essa parte para salvar.',
  'A note does not change what I ask you before doing something.':
    'A nota não muda o que eu pergunto antes de fazer.',
  'There is already a note for {app}. Edit that one.':
    'O {app} já tem uma nota. Edite a que existe.',
  'I never read or act in {app}, so it takes no note.':
    'Eu nunca leio nem mexo no {app}, então ele não aceita nota.',
  'I could not open your notes': 'Não consegui abrir as suas notas',
  'The file is not as Mexerica left it, so I will not use anything from it.':
    'O arquivo não está como o Mexerica deixou, então não vou usar nada do que está nele.',
  'This Mac has no safe place to keep notes.':
    'Este Mac não tem um lugar seguro para guardar notas.',
  'You already have {max} notes. Delete one to save another.':
    'Você já tem {max} notas. Apague uma para salvar outra.',
}

type NotesKey = keyof typeof NOTES_PT_BR

export const NOTES_LOCALES: Record<Exclude<Locale, 'en'>, Record<NotesKey, string>> = {
  'pt-BR': NOTES_PT_BR,
  'pt-PT': {
    'App notes': 'Notas por app',
    'New note': 'Nova nota',
    'Edit note': 'Editar nota',
    'Delete note': 'Apagar nota',
    'No notes': 'Nenhuma nota',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'Diga como a Skyberga deve fazer numa app, como “assine assim” no Mail.',
    'The AI only gets the note of the app being used.':
      'A IA só recebe a nota da app que está a ser usada.',
    'I deleted the note for {app}': 'Apaguei a nota de {app}',
    'App|note': 'App',
    'None chosen': 'Nenhuma escolhida',
    'Choose app': 'Escolher app',
    'Change|note': 'Trocar',
    'What to do in it': 'O que fazer nela',
    'For example: sign “Best, Ana”': 'Por exemplo: assine “Abraço, Ana”',
    'It has a password or a code. Take that part out to save.':
      'Há aqui uma palavra-passe ou um código. Tire essa parte para guardar.',
    'A note does not change what I ask you before doing something.':
      'A nota não muda o que pergunto antes de fazer.',
    'There is already a note for {app}. Edit that one.':
      '{app} já tem uma nota. Edite a que existe.',
    'I never read or act in {app}, so it takes no note.':
      'Nunca leio nem mexo em {app}, por isso não aceita nota.',
    'I could not open your notes': 'Não consegui abrir as suas notas',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'O ficheiro não está como o Mexerica o deixou, por isso não vou usar nada do que lá está.',
    'This Mac has no safe place to keep notes.':
      'Este Mac não tem um lugar seguro para guardar notas.',
    'You already have {max} notes. Delete one to save another.':
      'Já tem {max} notas. Apague uma para guardar outra.',
  },
  es: {
    'App notes': 'Notas por app',
    'New note': 'Nueva nota',
    'Edit note': 'Editar nota',
    'Delete note': 'Eliminar nota',
    'No notes': 'No hay notas',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'Di cómo debe hacer las cosas Skyberga en una app, como «firma así» en Mail.',
    'The AI only gets the note of the app being used.':
      'La IA solo recibe la nota de la app que se está usando.',
    'I deleted the note for {app}': 'Eliminé la nota de {app}',
    'App|note': 'App',
    'None chosen': 'Ninguna elegida',
    'Choose app': 'Elegir app',
    'Change|note': 'Cambiar',
    'What to do in it': 'Qué hacer en ella',
    'For example: sign “Best, Ana”': 'Por ejemplo: firma «Un abrazo, Ana»',
    'It has a password or a code. Take that part out to save.':
      'Aquí hay una contraseña o un código. Quita esa parte para guardar.',
    'A note does not change what I ask you before doing something.':
      'La nota no cambia lo que te pregunto antes de hacer algo.',
    'There is already a note for {app}. Edit that one.':
      '{app} ya tiene una nota. Edita la que existe.',
    'I never read or act in {app}, so it takes no note.':
      'Nunca leo ni hago nada en {app}, así que no admite nota.',
    'I could not open your notes': 'No pude abrir tus notas',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'El archivo no está como lo dejó Mexerica, así que no usaré nada de lo que contiene.',
    'This Mac has no safe place to keep notes.':
      'Este Mac no tiene un lugar seguro para guardar notas.',
    'You already have {max} notes. Delete one to save another.':
      'Ya tienes {max} notas. Elimina una para guardar otra.',
  },
  'es-AR': {
    'App notes': 'Notas por app',
    'New note': 'Nueva nota',
    'Edit note': 'Editar nota',
    'Delete note': 'Eliminar nota',
    'No notes': 'No hay notas',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'Decí cómo tiene que hacer las cosas Skyberga en una app, como “firmá así” en Mail.',
    'The AI only gets the note of the app being used.':
      'La IA solo recibe la nota de la app que se está usando.',
    'I deleted the note for {app}': 'Eliminé la nota de {app}',
    'App|note': 'App',
    'None chosen': 'Ninguna elegida',
    'Choose app': 'Elegir app',
    'Change|note': 'Cambiar',
    'What to do in it': 'Qué hacer en ella',
    'For example: sign “Best, Ana”': 'Por ejemplo: firmá “Un abrazo, Ana”',
    'It has a password or a code. Take that part out to save.':
      'Acá hay una contraseña o un código. Sacá esa parte para guardar.',
    'A note does not change what I ask you before doing something.':
      'La nota no cambia lo que te pregunto antes de hacer algo.',
    'There is already a note for {app}. Edit that one.':
      '{app} ya tiene una nota. Editá la que existe.',
    'I never read or act in {app}, so it takes no note.':
      'Nunca leo ni hago nada en {app}, así que no admite nota.',
    'I could not open your notes': 'No pude abrir tus notas',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'El archivo no está como lo dejó Mexerica, así que no voy a usar nada de lo que contiene.',
    'This Mac has no safe place to keep notes.':
      'Esta Mac no tiene un lugar seguro para guardar notas.',
    'You already have {max} notes. Delete one to save another.':
      'Ya tenés {max} notas. Eliminá una para guardar otra.',
  },
  fr: {
    'App notes': 'Notes par app',
    'New note': 'Nouvelle note',
    'Edit note': 'Modifier la note',
    'Delete note': 'Supprimer la note',
    'No notes': 'Aucune note',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'Dites à Skyberga comment faire dans une app, par exemple « signe comme ça » dans Mail.',
    'The AI only gets the note of the app being used.':
      'L’IA ne reçoit que la note de l’app utilisée.',
    'I deleted the note for {app}': 'J’ai supprimé la note de {app}',
    'App|note': 'App',
    'None chosen': 'Aucune choisie',
    'Choose app': 'Choisir une app',
    'Change|note': 'Changer',
    'What to do in it': 'Ce qu’il faut y faire',
    'For example: sign “Best, Ana”': 'Par exemple : signe « Bien à vous, Ana »',
    'It has a password or a code. Take that part out to save.':
      'Il y a ici un mot de passe ou un code. Retirez cette partie pour enregistrer.',
    'A note does not change what I ask you before doing something.':
      'La note ne change pas ce que je vous demande avant d’agir.',
    'There is already a note for {app}. Edit that one.':
      '{app} a déjà une note. Modifiez celle qui existe.',
    'I never read or act in {app}, so it takes no note.':
      'Je ne lis rien et ne fais rien dans {app}, donc pas de note possible.',
    'I could not open your notes': 'Je n’ai pas pu ouvrir vos notes',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'Le fichier n’est pas tel que Mexerica l’a laissé, je n’utiliserai donc rien de ce qu’il contient.',
    'This Mac has no safe place to keep notes.':
      'Ce Mac n’a pas d’endroit sûr pour garder des notes.',
    'You already have {max} notes. Delete one to save another.':
      'Vous avez déjà {max} notes. Supprimez-en une pour en enregistrer une autre.',
  },
  it: {
    'App notes': 'Note per app',
    'New note': 'Nuova nota',
    'Edit note': 'Modifica nota',
    'Delete note': 'Elimina nota',
    'No notes': 'Nessuna nota',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'Di’ a Skyberga come fare in un’app, per esempio “firma così” in Mail.',
    'The AI only gets the note of the app being used.': 'L’IA riceve solo la nota dell’app in uso.',
    'I deleted the note for {app}': 'Ho eliminato la nota di {app}',
    'App|note': 'App',
    'None chosen': 'Nessuna scelta',
    'Choose app': 'Scegli app',
    'Change|note': 'Cambia',
    'What to do in it': 'Cosa fare lì',
    'For example: sign “Best, Ana”': 'Per esempio: firma “Un abbraccio, Ana”',
    'It has a password or a code. Take that part out to save.':
      'Qui c’è una password o un codice. Togli quella parte per salvare.',
    'A note does not change what I ask you before doing something.':
      'La nota non cambia quello che ti chiedo prima di agire.',
    'There is already a note for {app}. Edit that one.':
      '{app} ha già una nota. Modifica quella che c’è.',
    'I never read or act in {app}, so it takes no note.':
      'Non leggo e non faccio mai nulla in {app}, quindi non accetta note.',
    'I could not open your notes': 'Non sono riuscito ad aprire le tue note',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'Il file non è come Mexerica l’ha lasciato, quindi non userò niente di ciò che contiene.',
    'This Mac has no safe place to keep notes.':
      'Questo Mac non ha un posto sicuro dove tenere le note.',
    'You already have {max} notes. Delete one to save another.':
      'Hai già {max} note. Eliminane una per salvarne un’altra.',
  },
  de: {
    'App notes': 'Notizen pro App',
    'New note': 'Neue Notiz',
    'Edit note': 'Notiz bearbeiten',
    'Delete note': 'Notiz löschen',
    'No notes': 'Keine Notizen',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'Sagen Sie Skyberga, wie es in einer App vorgehen soll, zum Beispiel „so unterschreiben“ in Mail.',
    'The AI only gets the note of the app being used.':
      'Die KI bekommt nur die Notiz der App, die gerade benutzt wird.',
    'I deleted the note for {app}': 'Notiz für {app} gelöscht',
    'App|note': 'App',
    'None chosen': 'Keine gewählt',
    'Choose app': 'App wählen',
    'Change|note': 'Ändern',
    'What to do in it': 'Was dort zu tun ist',
    'For example: sign “Best, Ana”': 'Zum Beispiel: unterschreibe mit „Viele Grüße, Ana“',
    'It has a password or a code. Take that part out to save.':
      'Hier steht ein Passwort oder ein Code. Entfernen Sie diesen Teil, um zu speichern.',
    'A note does not change what I ask you before doing something.':
      'Eine Notiz ändert nicht, was ich Sie vorher frage.',
    'There is already a note for {app}. Edit that one.':
      'Für {app} gibt es schon eine Notiz. Bearbeiten Sie diese.',
    'I never read or act in {app}, so it takes no note.':
      'In {app} lese und tue ich nie etwas, deshalb ist dort keine Notiz möglich.',
    'I could not open your notes': 'Ich konnte Ihre Notizen nicht öffnen',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'Die Datei ist nicht so, wie Mexerica sie hinterlassen hat. Deshalb verwende ich nichts daraus.',
    'This Mac has no safe place to keep notes.': 'Dieser Mac hat keinen sicheren Ort für Notizen.',
    'You already have {max} notes. Delete one to save another.':
      'Sie haben schon {max} Notizen. Löschen Sie eine, um eine andere zu speichern.',
  },
  pl: {
    'App notes': 'Notatki do aplikacji',
    'New note': 'Nowa notatka',
    'Edit note': 'Edytuj notatkę',
    'Delete note': 'Usuń notatkę',
    'No notes': 'Brak notatek',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'Powiedz, jak Skyberga ma działać w danej aplikacji, na przykład „podpisuj tak” w Mail.',
    'The AI only gets the note of the app being used.':
      'AI dostaje tylko notatkę aplikacji, która jest używana.',
    'I deleted the note for {app}': 'Usunięto notatkę do {app}',
    'App|note': 'Aplikacja',
    'None chosen': 'Nie wybrano',
    'Choose app': 'Wybierz aplikację',
    'Change|note': 'Zmień',
    'What to do in it': 'Co w niej robić',
    'For example: sign “Best, Ana”': 'Na przykład: podpisuj „Pozdrawiam, Ana”',
    'It has a password or a code. Take that part out to save.':
      'Jest tu hasło lub kod. Usuń tę część, aby zapisać.',
    'A note does not change what I ask you before doing something.':
      'Notatka nie zmienia tego, o co pytam przed działaniem.',
    'There is already a note for {app}. Edit that one.':
      '{app} ma już notatkę. Edytuj tę, która jest.',
    'I never read or act in {app}, so it takes no note.':
      'W {app} nigdy nic nie czytam ani nie robię, więc nie można dodać notatki.',
    'I could not open your notes': 'Nie udało się otworzyć notatek',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'Plik nie jest taki, jakim zostawiła go Mexerica, więc nic z niego nie użyję.',
    'This Mac has no safe place to keep notes.': 'Ten Mac nie ma bezpiecznego miejsca na notatki.',
    'You already have {max} notes. Delete one to save another.':
      'Liczba notatek to już {max}. Usuń jedną, aby zapisać inną.',
  },
  ru: {
    'App notes': 'Заметки для приложений',
    'New note': 'Новая заметка',
    'Edit note': 'Изменить заметку',
    'Delete note': 'Удалить заметку',
    'No notes': 'Нет заметок',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'Скажите, как Skyberga должна действовать в приложении, например «подписывай так» в Mail.',
    'The AI only gets the note of the app being used.':
      'ИИ получает только заметку приложения, которое используется.',
    'I deleted the note for {app}': 'Заметка для {app} удалена',
    'App|note': 'Приложение',
    'None chosen': 'Не выбрано',
    'Choose app': 'Выбрать приложение',
    'Change|note': 'Сменить',
    'What to do in it': 'Что в нём делать',
    'For example: sign “Best, Ana”': 'Например: подписывай «С уважением, Ана»',
    'It has a password or a code. Take that part out to save.':
      'Здесь есть пароль или код. Уберите эту часть, чтобы сохранить.',
    'A note does not change what I ask you before doing something.':
      'Заметка не меняет того, о чём я спрашиваю перед действием.',
    'There is already a note for {app}. Edit that one.': 'Для {app} уже есть заметка. Измените её.',
    'I never read or act in {app}, so it takes no note.':
      'В {app} я никогда ничего не читаю и не делаю, поэтому заметку добавить нельзя.',
    'I could not open your notes': 'Не удалось открыть ваши заметки',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'Файл не такой, каким его оставила Mexerica, поэтому ничего из него использоваться не будет.',
    'This Mac has no safe place to keep notes.':
      'На этом Mac нет надёжного места для хранения заметок.',
    'You already have {max} notes. Delete one to save another.':
      'Заметок уже {max}. Удалите одну, чтобы сохранить другую.',
  },
  uk: {
    'App notes': 'Нотатки для застосунків',
    'New note': 'Нова нотатка',
    'Edit note': 'Змінити нотатку',
    'Delete note': 'Видалити нотатку',
    'No notes': 'Немає нотаток',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'Скажіть, як Skyberga має діяти в застосунку, наприклад «підписуй так» у Mail.',
    'The AI only gets the note of the app being used.':
      'ШІ отримує лише нотатку застосунку, який використовується.',
    'I deleted the note for {app}': 'Нотатку для {app} видалено',
    'App|note': 'Застосунок',
    'None chosen': 'Не вибрано',
    'Choose app': 'Вибрати застосунок',
    'Change|note': 'Змінити',
    'What to do in it': 'Що в ньому робити',
    'For example: sign “Best, Ana”': 'Наприклад: підписуй «З повагою, Ана»',
    'It has a password or a code. Take that part out to save.':
      'Тут є пароль або код. Приберіть цю частину, щоб зберегти.',
    'A note does not change what I ask you before doing something.':
      'Нотатка не змінює того, про що я питаю перед дією.',
    'There is already a note for {app}. Edit that one.': 'Для {app} уже є нотатка. Змініть її.',
    'I never read or act in {app}, so it takes no note.':
      'У {app} я ніколи нічого не читаю й не роблю, тому нотатку додати не можна.',
    'I could not open your notes': 'Не вдалося відкрити ваші нотатки',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'Файл не такий, яким його залишила Mexerica, тому нічого з нього не використовуватиметься.',
    'This Mac has no safe place to keep notes.':
      'На цьому Mac немає надійного місця для зберігання нотаток.',
    'You already have {max} notes. Delete one to save another.':
      'Нотаток уже {max}. Видаліть одну, щоб зберегти іншу.',
  },
  id: {
    'App notes': 'Catatan per app',
    'New note': 'Catatan baru',
    'Edit note': 'Edit catatan',
    'Delete note': 'Hapus catatan',
    'No notes': 'Tidak ada catatan',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'Beri tahu cara Skyberga bekerja di sebuah app, misalnya “tanda tangani begini” di Mail.',
    'The AI only gets the note of the app being used.':
      'AI hanya menerima catatan app yang sedang dipakai.',
    'I deleted the note for {app}': 'Catatan untuk {app} dihapus',
    'App|note': 'App',
    'None chosen': 'Belum dipilih',
    'Choose app': 'Pilih app',
    'Change|note': 'Ganti',
    'What to do in it': 'Apa yang dilakukan di sana',
    'For example: sign “Best, Ana”': 'Misalnya: tanda tangani “Salam, Ana”',
    'It has a password or a code. Take that part out to save.':
      'Ada kata sandi atau kode di sini. Hapus bagian itu untuk menyimpan.',
    'A note does not change what I ask you before doing something.':
      'Catatan tidak mengubah apa yang saya tanyakan sebelum bertindak.',
    'There is already a note for {app}. Edit that one.':
      '{app} sudah punya catatan. Edit yang sudah ada.',
    'I never read or act in {app}, so it takes no note.':
      'Saya tidak pernah membaca atau bertindak di {app}, jadi tidak bisa diberi catatan.',
    'I could not open your notes': 'Catatan Anda tidak bisa dibuka',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'File ini tidak seperti yang ditinggalkan Mexerica, jadi tidak ada isinya yang akan saya pakai.',
    'This Mac has no safe place to keep notes.':
      'Mac ini tidak punya tempat aman untuk menyimpan catatan.',
    'You already have {max} notes. Delete one to save another.':
      'Anda sudah punya {max} catatan. Hapus satu untuk menyimpan yang lain.',
  },
  ja: {
    'App notes': 'アプリごとのメモ',
    'New note': '新しいメモ',
    'Edit note': 'メモを編集',
    'Delete note': 'メモを削除',
    'No notes': 'メモはありません',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'アプリでの Skyberga のやり方を書いておけます。たとえば Mail では「署名はこう」。',
    'The AI only gets the note of the app being used.':
      'AI に渡るのは、使っているアプリのメモだけです。',
    'I deleted the note for {app}': '{app} のメモを削除しました',
    'App|note': 'アプリ',
    'None chosen': '未選択',
    'Choose app': 'アプリを選択',
    'Change|note': '変更',
    'What to do in it': 'そのアプリですること',
    'For example: sign “Best, Ana”': '例：「よろしくお願いします、Ana」と署名する',
    'It has a password or a code. Take that part out to save.':
      'パスワードかコードが含まれています。その部分を消すと保存できます。',
    'A note does not change what I ask you before doing something.':
      'メモを書いても、実行前に確認する内容は変わりません。',
    'There is already a note for {app}. Edit that one.':
      '{app} のメモはすでにあります。そちらを編集してください。',
    'I never read or act in {app}, so it takes no note.':
      '{app} では読み取りも操作も一切しないため、メモは付けられません。',
    'I could not open your notes': 'メモを開けませんでした',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'ファイルが Mexerica の保存した状態と違うため、中の内容は何も使いません。',
    'This Mac has no safe place to keep notes.': 'この Mac にはメモの安全な保存場所がありません。',
    'You already have {max} notes. Delete one to save another.':
      'メモがすでに {max} 件あります。別のメモを保存するには 1 件削除してください。',
  },
  ko: {
    'App notes': '앱별 메모',
    'New note': '새 메모',
    'Edit note': '메모 편집',
    'Delete note': '메모 삭제',
    'No notes': '메모 없음',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      '앱에서 Skyberga가 어떻게 해야 하는지 적어 두세요. 예: Mail에서 “이렇게 서명해”.',
    'The AI only gets the note of the app being used.': 'AI는 사용 중인 앱의 메모만 받습니다.',
    'I deleted the note for {app}': '{app} 메모를 삭제했습니다',
    'App|note': '앱',
    'None chosen': '선택 안 함',
    'Choose app': '앱 선택',
    'Change|note': '변경',
    'What to do in it': '그 앱에서 할 일',
    'For example: sign “Best, Ana”': '예: “감사합니다, Ana”로 서명해',
    'It has a password or a code. Take that part out to save.':
      '비밀번호나 코드가 들어 있습니다. 그 부분을 지워야 저장할 수 있습니다.',
    'A note does not change what I ask you before doing something.':
      '메모는 제가 실행하기 전에 묻는 내용을 바꾸지 않습니다.',
    'There is already a note for {app}. Edit that one.':
      '{app}에는 이미 메모가 있습니다. 기존 메모를 편집하세요.',
    'I never read or act in {app}, so it takes no note.':
      '{app}에서는 읽거나 조작하지 않으므로 메모를 붙일 수 없습니다.',
    'I could not open your notes': '메모를 열 수 없습니다',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      '파일이 Mexerica가 남긴 상태와 달라서 그 안의 내용은 사용하지 않습니다.',
    'This Mac has no safe place to keep notes.': '이 Mac에는 메모를 안전하게 보관할 곳이 없습니다.',
    'You already have {max} notes. Delete one to save another.':
      '메모가 이미 {max}개입니다. 다른 메모를 저장하려면 하나를 삭제하세요.',
  },
  'zh-CN': {
    'App notes': '按 App 的备注',
    'New note': '新备注',
    'Edit note': '编辑备注',
    'Delete note': '删除备注',
    'No notes': '没有备注',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      '告诉 Skyberga 在某个 App 里该怎么做，比如在 Mail 里“这样签名”。',
    'The AI only gets the note of the app being used.': 'AI 只会收到正在使用的 App 的备注。',
    'I deleted the note for {app}': '已删除 {app} 的备注',
    'App|note': 'App',
    'None chosen': '未选择',
    'Choose app': '选择 App',
    'Change|note': '更换',
    'What to do in it': '在其中怎么做',
    'For example: sign “Best, Ana”': '例如：签名写“祝好，Ana”',
    'It has a password or a code. Take that part out to save.':
      '这里有密码或验证码。请去掉这部分再保存。',
    'A note does not change what I ask you before doing something.':
      '备注不会改变我在操作前要问您的内容。',
    'There is already a note for {app}. Edit that one.': '{app} 已有备注。请编辑现有的那条。',
    'I never read or act in {app}, so it takes no note.':
      '我从不读取或操作 {app}，所以它不能添加备注。',
    'I could not open your notes': '无法打开您的备注',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      '文件与 Mexerica 留下时不同，所以其中的内容都不会使用。',
    'This Mac has no safe place to keep notes.': '这台 Mac 没有安全的地方存放备注。',
    'You already have {max} notes. Delete one to save another.':
      '您已有 {max} 条备注。删除一条才能保存新的。',
  },
  'zh-TW': {
    'App notes': '依 App 的備註',
    'New note': '新備註',
    'Edit note': '編輯備註',
    'Delete note': '刪除備註',
    'No notes': '沒有備註',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      '告訴 Skyberga 在某個 App 裡該怎麼做，例如在 Mail 裡「這樣簽名」。',
    'The AI only gets the note of the app being used.': 'AI 只會收到正在使用的 App 的備註。',
    'I deleted the note for {app}': '已刪除 {app} 的備註',
    'App|note': 'App',
    'None chosen': '未選擇',
    'Choose app': '選擇 App',
    'Change|note': '更換',
    'What to do in it': '在其中怎麼做',
    'For example: sign “Best, Ana”': '例如：簽名寫「祝好，Ana」',
    'It has a password or a code. Take that part out to save.':
      '這裡有密碼或驗證碼。請去掉這部分再儲存。',
    'A note does not change what I ask you before doing something.':
      '備註不會改變我在操作前要問您的內容。',
    'There is already a note for {app}. Edit that one.': '{app} 已有備註。請編輯現有的那則。',
    'I never read or act in {app}, so it takes no note.':
      '我從不讀取或操作 {app}，所以它不能加上備註。',
    'I could not open your notes': '無法打開您的備註',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      '檔案與 Mexerica 留下時不同，所以其中的內容都不會使用。',
    'This Mac has no safe place to keep notes.': '這台 Mac 沒有安全的地方存放備註。',
    'You already have {max} notes. Delete one to save another.':
      '您已有 {max} 則備註。刪除一則才能儲存新的。',
  },
  th: {
    'App notes': 'โน้ตแยกตามแอป',
    'New note': 'โน้ตใหม่',
    'Edit note': 'แก้ไขโน้ต',
    'Delete note': 'ลบโน้ต',
    'No notes': 'ยังไม่มีโน้ต',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'บอก Skyberga ว่าให้ทำอย่างไรในแอปหนึ่ง ๆ เช่น “ลงชื่อแบบนี้” ใน Mail',
    'The AI only gets the note of the app being used.': 'AI จะได้รับเฉพาะโน้ตของแอปที่กำลังใช้อยู่',
    'I deleted the note for {app}': 'ลบโน้ตของ {app} แล้ว',
    'App|note': 'แอป',
    'None chosen': 'ยังไม่ได้เลือก',
    'Choose app': 'เลือกแอป',
    'Change|note': 'เปลี่ยน',
    'What to do in it': 'ให้ทำอะไรในแอปนี้',
    'For example: sign “Best, Ana”': 'เช่น ลงชื่อ “ด้วยความนับถือ Ana”',
    'It has a password or a code. Take that part out to save.':
      'มีรหัสผ่านหรือรหัสยืนยันอยู่ในนี้ ลบส่วนนั้นออกเพื่อบันทึก',
    'A note does not change what I ask you before doing something.':
      'โน้ตไม่เปลี่ยนสิ่งที่ฉันถามคุณก่อนลงมือทำ',
    'There is already a note for {app}. Edit that one.': '{app} มีโน้ตอยู่แล้ว ให้แก้ไขโน้ตเดิม',
    'I never read or act in {app}, so it takes no note.':
      'ฉันไม่เคยอ่านหรือทำอะไรใน {app} จึงใส่โน้ตไม่ได้',
    'I could not open your notes': 'เปิดโน้ตของคุณไม่ได้',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'ไฟล์ไม่เหมือนตอนที่ Mexerica บันทึกไว้ จึงจะไม่ใช้อะไรจากไฟล์นี้',
    'This Mac has no safe place to keep notes.': 'Mac เครื่องนี้ไม่มีที่ปลอดภัยสำหรับเก็บโน้ต',
    'You already have {max} notes. Delete one to save another.':
      'คุณมีโน้ต {max} รายการแล้ว ลบหนึ่งรายการเพื่อบันทึกรายการใหม่',
  },
  hi: {
    'App notes': 'ऐप के नोट',
    'New note': 'नया नोट',
    'Edit note': 'नोट बदलें',
    'Delete note': 'नोट हटाएँ',
    'No notes': 'कोई नोट नहीं',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'Skyberga को बताएँ कि किसी ऐप में काम कैसे करना है, जैसे Mail में “ऐसे साइन करो”।',
    'The AI only gets the note of the app being used.':
      'AI को सिर्फ़ इस्तेमाल हो रहे ऐप का नोट मिलता है।',
    'I deleted the note for {app}': '{app} का नोट हटाया गया',
    'App|note': 'ऐप',
    'None chosen': 'कोई नहीं चुना',
    'Choose app': 'ऐप चुनें',
    'Change|note': 'बदलें',
    'What to do in it': 'इसमें क्या करना है',
    'For example: sign “Best, Ana”': 'जैसे: “शुभकामनाएँ, Ana” लिखकर साइन करो',
    'It has a password or a code. Take that part out to save.':
      'इसमें पासवर्ड या कोड है। सहेजने के लिए वह हिस्सा हटाएँ।',
    'A note does not change what I ask you before doing something.':
      'नोट से यह नहीं बदलता कि कुछ करने से पहले मैं आपसे क्या पूछता हूँ।',
    'There is already a note for {app}. Edit that one.': '{app} का नोट पहले से है। उसी को बदलें।',
    'I never read or act in {app}, so it takes no note.':
      'मैं {app} में कभी कुछ पढ़ता या करता नहीं, इसलिए इसमें नोट नहीं जुड़ता।',
    'I could not open your notes': 'आपके नोट खुल नहीं सके',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'फ़ाइल वैसी नहीं है जैसी Mexerica ने छोड़ी थी, इसलिए इसमें से कुछ भी इस्तेमाल नहीं होगा।',
    'This Mac has no safe place to keep notes.': 'इस Mac पर नोट रखने की सुरक्षित जगह नहीं है।',
    'You already have {max} notes. Delete one to save another.':
      'आपके पास पहले से {max} नोट हैं। नया सहेजने के लिए एक हटाएँ।',
  },
  bn: {
    'App notes': 'অ্যাপের নোট',
    'New note': 'নতুন নোট',
    'Edit note': 'নোট সম্পাদনা করুন',
    'Delete note': 'নোট মুছুন',
    'No notes': 'কোনো নোট নেই',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'কোনো অ্যাপে Skyberga কীভাবে কাজ করবে তা বলুন, যেমন Mail-এ “এভাবে সই করো”।',
    'The AI only gets the note of the app being used.': 'AI শুধু ব্যবহৃত অ্যাপের নোটটি পায়।',
    'I deleted the note for {app}': '{app}-এর নোট মুছে ফেলা হয়েছে',
    'App|note': 'অ্যাপ',
    'None chosen': 'কিছু বাছা হয়নি',
    'Choose app': 'অ্যাপ বাছুন',
    'Change|note': 'বদলান',
    'What to do in it': 'সেখানে কী করতে হবে',
    'For example: sign “Best, Ana”': 'যেমন: “শুভেচ্ছা, Ana” লিখে সই করো',
    'It has a password or a code. Take that part out to save.':
      'এখানে পাসওয়ার্ড বা কোড আছে। সংরক্ষণ করতে ওই অংশটি মুছুন।',
    'A note does not change what I ask you before doing something.':
      'কিছু করার আগে আমি যা জিজ্ঞেস করি, নোট তা বদলায় না।',
    'There is already a note for {app}. Edit that one.':
      '{app}-এর নোট আগে থেকেই আছে। সেটি সম্পাদনা করুন।',
    'I never read or act in {app}, so it takes no note.':
      'আমি {app}-এ কখনো কিছু পড়ি বা করি না, তাই এতে নোট রাখা যায় না।',
    'I could not open your notes': 'আপনার নোট খোলা যায়নি',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'ফাইলটি Mexerica যেমন রেখেছিল তেমন নেই, তাই এর কিছুই ব্যবহার করা হবে না।',
    'This Mac has no safe place to keep notes.': 'এই Mac-এ নোট রাখার নিরাপদ জায়গা নেই।',
    'You already have {max} notes. Delete one to save another.':
      'আপনার আগে থেকেই {max}টি নোট আছে। আরেকটি রাখতে একটি মুছুন।',
  },
  ur: {
    'App notes': 'ایپ کے نوٹس',
    'New note': 'نیا نوٹ',
    'Edit note': 'نوٹ میں ترمیم کریں',
    'Delete note': 'نوٹ حذف کریں',
    'No notes': 'کوئی نوٹ نہیں',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'Skyberga کو بتائیں کہ کسی ایپ میں کام کیسے کرنا ہے، جیسے Mail میں “ایسے دستخط کرو”۔',
    'The AI only gets the note of the app being used.':
      'AI کو صرف استعمال ہونے والی ایپ کا نوٹ ملتا ہے۔',
    'I deleted the note for {app}': '{app} کا نوٹ حذف ہو گیا',
    'App|note': 'ایپ',
    'None chosen': 'کوئی منتخب نہیں',
    'Choose app': 'ایپ منتخب کریں',
    'Change|note': 'بدلیں',
    'What to do in it': 'اس میں کیا کرنا ہے',
    'For example: sign “Best, Ana”': 'مثلاً: “نیک تمنائیں، Ana” لکھ کر دستخط کرو',
    'It has a password or a code. Take that part out to save.':
      'اس میں پاس ورڈ یا کوڈ ہے۔ محفوظ کرنے کے لیے وہ حصہ ہٹا دیں۔',
    'A note does not change what I ask you before doing something.':
      'نوٹ سے یہ نہیں بدلتا کہ کچھ کرنے سے پہلے میں آپ سے کیا پوچھتا ہوں۔',
    'There is already a note for {app}. Edit that one.':
      '{app} کا نوٹ پہلے سے موجود ہے۔ اسی میں ترمیم کریں۔',
    'I never read or act in {app}, so it takes no note.':
      'میں {app} میں کبھی کچھ پڑھتا یا کرتا نہیں، اس لیے اس میں نوٹ نہیں لگ سکتا۔',
    'I could not open your notes': 'آپ کے نوٹس نہیں کھل سکے',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'فائل ویسی نہیں جیسی Mexerica نے چھوڑی تھی، اس لیے اس میں سے کچھ استعمال نہیں کیا جائے گا۔',
    'This Mac has no safe place to keep notes.': 'اس Mac پر نوٹس رکھنے کی محفوظ جگہ نہیں۔',
    'You already have {max} notes. Delete one to save another.':
      'آپ کے پاس پہلے سے {max} نوٹس ہیں۔ نیا محفوظ کرنے کے لیے ایک حذف کریں۔',
  },
  gn: {
    'App notes': 'App-kuéra nota',
    'New note': 'Nota pyahu',
    'Edit note': 'Emoambue nota',
    'Delete note': 'Embogue nota',
    'No notes': 'Ndaipóri nota',
    'Tell Skyberga how to do things in an app, like “sign this way” in Mail.':
      'Ere Skyberga-pe mba’éichapa ojapova’erã peteĩ app-pe, péicha “emboguapy péicha” Mail-pe.',
    'The AI only gets the note of the app being used.': 'IA ohupyty app ojeporúva nota añoite.',
    'I deleted the note for {app}': 'Ambogue {app} nota',
    'App|note': 'App',
    'None chosen': 'Ndojeporavói',
    'Choose app': 'Eiporavo app',
    'Change|note': 'Emoambue',
    'What to do in it': 'Mba’épa ojejapova’erã ipype',
    'For example: sign “Best, Ana”': 'Techapyrã: emboguapy “Aguyje, Ana”',
    'It has a password or a code. Take that part out to save.':
      'Oĩ ko’ápe contraseña térã código. Eipe’a upéva eñongatu hag̃ua.',
    'A note does not change what I ask you before doing something.':
      'Nota nomoambuéi mba’épa aporandu ndéve ajapo mboyve.',
    'There is already a note for {app}. Edit that one.':
      '{app} oguerekóma nota. Emoambue upe oĩva.',
    'I never read or act in {app}, so it takes no note.':
      'Araka’eve namoñe’ẽi ha ndajapói mba’eve {app}-pe, upévare ndaikatúi oreko nota.',
    'I could not open your notes': 'Ndaikatúi ambojuruja ne nota-kuéra',
    'The file is not as Mexerica left it, so I will not use anything from it.':
      'Pe archivo ndaha’éi Mexerica ohejahaguéicha, upévare ndaiporumo’ãi mba’eve oĩva ipype.',
    'This Mac has no safe place to keep notes.':
      'Ko Mac ndoguerekói tenda hekorosãva oñeñongatu hag̃ua nota.',
    'You already have {max} notes. Delete one to save another.':
      'Reguerekóma {max} nota. Embogue peteĩ eñongatu hag̃ua ambue.',
  },
}
