// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The question on the bar about Reminders, Calendar and Notes, in every app locale (English key).
import type { Locale } from '../../i18n/languages.ts'

export const ACCESS_PT_BR = {
  'May I read your Reminders and create new ones on this Mac?':
    'Posso ler seus Lembretes e criar novos neste Mac?',
  'May I read your Calendar and create new events on this Mac?':
    'Posso ler seu Calendário e criar novos eventos neste Mac?',
  'May I read your Notes and create new ones on this Mac?':
    'Posso ler suas Notas e criar novas neste Mac?',
  'Change “{to}”?': 'Alterar “{to}”?',
  "Don't change": 'Não alterar',
  'To allow it, click the button.': 'Para permitir, clique no botão.',
} as const

export type AccessKey = keyof typeof ACCESS_PT_BR

export const ACCESS_LOCALES: Record<Exclude<Locale, 'en'>, Record<AccessKey, string>> = {
  'pt-BR': ACCESS_PT_BR,
  'pt-PT': {
    'May I read your Reminders and create new ones on this Mac?':
      'Posso ler os seus Lembretes e criar novos neste Mac?',
    'May I read your Calendar and create new events on this Mac?':
      'Posso ler o seu Calendário e criar novos eventos neste Mac?',
    'May I read your Notes and create new ones on this Mac?':
      'Posso ler as suas Notas e criar novas neste Mac?',
    'Change “{to}”?': 'Alterar “{to}”?',
    "Don't change": 'Não alterar',
    'To allow it, click the button.': 'Para permitir, clique no botão.',
  },
  es: {
    'May I read your Reminders and create new ones on this Mac?':
      '¿Puedo leer tus Recordatorios y crear otros en este Mac?',
    'May I read your Calendar and create new events on this Mac?':
      '¿Puedo leer tu Calendario y crear eventos en este Mac?',
    'May I read your Notes and create new ones on this Mac?':
      '¿Puedo leer tus Notas y crear otras en este Mac?',
    'Change “{to}”?': '¿Cambiar “{to}”?',
    "Don't change": 'No cambiar',
    'To allow it, click the button.': 'Para permitirlo, haz clic en el botón.',
  },
  'es-AR': {
    'May I read your Reminders and create new ones on this Mac?':
      '¿Puedo leer tus Recordatorios y crear otros en esta Mac?',
    'May I read your Calendar and create new events on this Mac?':
      '¿Puedo leer tu Calendario y crear eventos en esta Mac?',
    'May I read your Notes and create new ones on this Mac?':
      '¿Puedo leer tus Notas y crear otras en esta Mac?',
    'Change “{to}”?': '¿Cambiar “{to}”?',
    "Don't change": 'No cambiar',
    'To allow it, click the button.': 'Para permitirlo, hacé clic en el botón.',
  },
  fr: {
    'May I read your Reminders and create new ones on this Mac?':
      'Puis-je lire vos Rappels et en créer sur ce Mac ?',
    'May I read your Calendar and create new events on this Mac?':
      'Puis-je lire votre Calendrier et créer des événements sur ce Mac ?',
    'May I read your Notes and create new ones on this Mac?':
      'Puis-je lire vos Notes et en créer sur ce Mac ?',
    'Change “{to}”?': 'Modifier « {to} » ?',
    "Don't change": 'Ne pas modifier',
    'To allow it, click the button.': 'Pour autoriser, cliquez sur le bouton.',
  },
  it: {
    'May I read your Reminders and create new ones on this Mac?':
      'Posso leggere i tuoi Promemoria e crearne di nuovi su questo Mac?',
    'May I read your Calendar and create new events on this Mac?':
      'Posso leggere il tuo Calendario e creare nuovi eventi su questo Mac?',
    'May I read your Notes and create new ones on this Mac?':
      'Posso leggere le tue Note e crearne di nuove su questo Mac?',
    'Change “{to}”?': 'Modificare “{to}”?',
    "Don't change": 'Non modificare',
    'To allow it, click the button.': 'Per consentire, fai clic sul pulsante.',
  },
  de: {
    'May I read your Reminders and create new ones on this Mac?':
      'Darf ich auf diesem Mac deine Erinnerungen lesen und neue erstellen?',
    'May I read your Calendar and create new events on this Mac?':
      'Darf ich auf diesem Mac deinen Kalender lesen und neue Termine erstellen?',
    'May I read your Notes and create new ones on this Mac?':
      'Darf ich auf diesem Mac deine Notizen lesen und neue erstellen?',
    'Change “{to}”?': '„{to}“ ändern?',
    "Don't change": 'Nicht ändern',
    'To allow it, click the button.': 'Klicke zum Erlauben auf die Schaltfläche.',
  },
  pl: {
    'May I read your Reminders and create new ones on this Mac?':
      'Czy mogę czytać Twoje Przypomnienia i tworzyć nowe na tym Macu?',
    'May I read your Calendar and create new events on this Mac?':
      'Czy mogę czytać Twój Kalendarz i tworzyć nowe wydarzenia na tym Macu?',
    'May I read your Notes and create new ones on this Mac?':
      'Czy mogę czytać Twoje Notatki i tworzyć nowe na tym Macu?',
    'Change “{to}”?': 'Zmienić „{to}”?',
    "Don't change": 'Nie zmieniaj',
    'To allow it, click the button.': 'Aby zezwolić, kliknij przycisk.',
  },
  ru: {
    'May I read your Reminders and create new ones on this Mac?':
      'Можно читать ваши Напоминания и создавать новые на этом Mac?',
    'May I read your Calendar and create new events on this Mac?':
      'Можно читать ваш Календарь и создавать новые события на этом Mac?',
    'May I read your Notes and create new ones on this Mac?':
      'Можно читать ваши Заметки и создавать новые на этом Mac?',
    'Change “{to}”?': 'Изменить «{to}»?',
    "Don't change": 'Не изменять',
    'To allow it, click the button.': 'Чтобы разрешить, нажмите кнопку.',
  },
  uk: {
    'May I read your Reminders and create new ones on this Mac?':
      'Чи можна читати ваші Нагадування й створювати нові на цьому Mac?',
    'May I read your Calendar and create new events on this Mac?':
      'Чи можна читати ваш Календар і створювати нові події на цьому Mac?',
    'May I read your Notes and create new ones on this Mac?':
      'Чи можна читати ваші Нотатки й створювати нові на цьому Mac?',
    'Change “{to}”?': 'Змінити «{to}»?',
    "Don't change": 'Не змінювати',
    'To allow it, click the button.': 'Щоб дозволити, натисніть кнопку.',
  },
  'zh-CN': {
    'May I read your Reminders and create new ones on this Mac?':
      '可以在这台 Mac 上读取你的提醒事项并新建吗？',
    'May I read your Calendar and create new events on this Mac?':
      '可以在这台 Mac 上读取你的日历并新建日程吗？',
    'May I read your Notes and create new ones on this Mac?':
      '可以在这台 Mac 上读取你的备忘录并新建吗？',
    'Change “{to}”?': '更改“{to}”？',
    "Don't change": '不更改',
    'To allow it, click the button.': '如要允许，请点击按钮。',
  },
  'zh-TW': {
    'May I read your Reminders and create new ones on this Mac?':
      '可以在這台 Mac 上讀取你的提醒事項並新增嗎？',
    'May I read your Calendar and create new events on this Mac?':
      '可以在這台 Mac 上讀取你的行事曆並新增行程嗎？',
    'May I read your Notes and create new ones on this Mac?':
      '可以在這台 Mac 上讀取你的備忘錄並新增嗎？',
    'Change “{to}”?': '更改「{to}」？',
    "Don't change": '不更改',
    'To allow it, click the button.': '如要允許，請按一下按鈕。',
  },
  ja: {
    'May I read your Reminders and create new ones on this Mac?':
      'この Mac でリマインダーを読み、新しく作成してもよいですか？',
    'May I read your Calendar and create new events on this Mac?':
      'この Mac でカレンダーを読み、予定を作成してもよいですか？',
    'May I read your Notes and create new ones on this Mac?':
      'この Mac でメモを読み、新しく作成してもよいですか？',
    'Change “{to}”?': '「{to}」を変更しますか？',
    "Don't change": '変更しない',
    'To allow it, click the button.': '許可するには、ボタンをクリックしてください。',
  },
  ko: {
    'May I read your Reminders and create new ones on this Mac?':
      '이 Mac에서 미리 알림을 읽고 새로 만들어도 될까요?',
    'May I read your Calendar and create new events on this Mac?':
      '이 Mac에서 캘린더를 읽고 새 일정을 만들어도 될까요?',
    'May I read your Notes and create new ones on this Mac?':
      '이 Mac에서 메모를 읽고 새로 만들어도 될까요?',
    'Change “{to}”?': '“{to}”을(를) 변경할까요?',
    "Don't change": '변경하지 않기',
    'To allow it, click the button.': '허용하려면 버튼을 클릭하세요.',
  },
  th: {
    'May I read your Reminders and create new ones on this Mac?':
      'ขออ่านเตือนความจำของคุณและสร้างรายการใหม่บน Mac เครื่องนี้ได้ไหม',
    'May I read your Calendar and create new events on this Mac?':
      'ขออ่านปฏิทินของคุณและสร้างกิจกรรมใหม่บน Mac เครื่องนี้ได้ไหม',
    'May I read your Notes and create new ones on this Mac?':
      'ขออ่านโน้ตของคุณและสร้างโน้ตใหม่บน Mac เครื่องนี้ได้ไหม',
    'Change “{to}”?': 'เปลี่ยน “{to}” ไหม',
    "Don't change": 'ไม่เปลี่ยน',
    'To allow it, click the button.': 'หากต้องการอนุญาต ให้คลิกปุ่ม',
  },
  id: {
    'May I read your Reminders and create new ones on this Mac?':
      'Bolehkah saya membaca Pengingat Anda dan membuat yang baru di Mac ini?',
    'May I read your Calendar and create new events on this Mac?':
      'Bolehkah saya membaca Kalender Anda dan membuat acara baru di Mac ini?',
    'May I read your Notes and create new ones on this Mac?':
      'Bolehkah saya membaca Catatan Anda dan membuat yang baru di Mac ini?',
    'Change “{to}”?': 'Ubah “{to}”?',
    "Don't change": 'Jangan ubah',
    'To allow it, click the button.': 'Untuk mengizinkan, klik tombolnya.',
  },
  hi: {
    'May I read your Reminders and create new ones on this Mac?':
      'क्या मैं इस Mac पर आपके रिमाइंडर पढ़ सकती हूँ और नए बना सकती हूँ?',
    'May I read your Calendar and create new events on this Mac?':
      'क्या मैं इस Mac पर आपका कैलेंडर पढ़ सकती हूँ और नए इवेंट बना सकती हूँ?',
    'May I read your Notes and create new ones on this Mac?':
      'क्या मैं इस Mac पर आपके नोट्स पढ़ सकती हूँ और नए बना सकती हूँ?',
    'Change “{to}”?': '“{to}” बदलें?',
    "Don't change": 'न बदलें',
    'To allow it, click the button.': 'अनुमति देने के लिए बटन पर क्लिक करें।',
  },
  bn: {
    'May I read your Reminders and create new ones on this Mac?':
      'আমি কি এই Mac-এ আপনার রিমাইন্ডার পড়তে ও নতুন তৈরি করতে পারি?',
    'May I read your Calendar and create new events on this Mac?':
      'আমি কি এই Mac-এ আপনার ক্যালেন্ডার পড়তে ও নতুন ইভেন্ট তৈরি করতে পারি?',
    'May I read your Notes and create new ones on this Mac?':
      'আমি কি এই Mac-এ আপনার নোট পড়তে ও নতুন তৈরি করতে পারি?',
    'Change “{to}”?': '“{to}” পরিবর্তন করবেন?',
    "Don't change": 'পরিবর্তন করবেন না',
    'To allow it, click the button.': 'অনুমতি দিতে বোতামে ক্লিক করুন।',
  },
  ur: {
    'May I read your Reminders and create new ones on this Mac?':
      'کیا میں اس Mac پر آپ کی یاد دہانیاں پڑھ سکتی ہوں اور نئی بنا سکتی ہوں؟',
    'May I read your Calendar and create new events on this Mac?':
      'کیا میں اس Mac پر آپ کا کیلنڈر پڑھ سکتی ہوں اور نئے ایونٹ بنا سکتی ہوں؟',
    'May I read your Notes and create new ones on this Mac?':
      'کیا میں اس Mac پر آپ کے نوٹس پڑھ سکتی ہوں اور نئے بنا سکتی ہوں؟',
    'Change “{to}”?': '“{to}” تبدیل کریں؟',
    "Don't change": 'تبدیل نہ کریں',
    'To allow it, click the button.': 'اجازت دینے کے لیے بٹن پر کلک کریں۔',
  },
  gn: {
    'May I read your Reminders and create new ones on this Mac?':
      'Ikatúpa amoñe’ẽ ne mandu’arã ha ajapo ipyahúva ko Mac-pe?',
    'May I read your Calendar and create new events on this Mac?':
      'Ikatúpa amoñe’ẽ ne Calendario ha ajapo tembiapo pyahu ko Mac-pe?',
    'May I read your Notes and create new ones on this Mac?':
      'Ikatúpa amoñe’ẽ ne Notas ha ajapo ipyahúva ko Mac-pe?',
    'Change “{to}”?': '¿Emoambuépa “{to}”?',
    "Don't change": 'Ani emoambue',
    'To allow it, click the button.': 'Emoneĩ hag̃ua, eclic votõme.',
  },
}
