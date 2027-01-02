// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Why the Mac app asks for Calendar, Reminders, Contacts and Apple Events, in every language the
// app has. The keys are the macOS lproj folder names; `en` is the Info.plist itself, every other
// one an InfoPlist.strings file under mac-info-plist/<lproj>.lproj, which a test keeps in step.

export const macUsageDescriptions = {
  en: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica reads and changes your calendar events only for a bot you allow to use Calendar on this Mac.',
    NSRemindersFullAccessUsageDescription:
      'Mexerica reads and changes your reminders only for a bot you allow to use Reminders on this Mac.',
    NSContactsUsageDescription:
      'Mexerica looks up contacts, with only the fields you allow, for a bot you allow to use Contacts on this Mac.',
    NSAppleEventsUsageDescription:
      'Mexerica uses automation to notify Computer Use when an agent turn ends, and to search and edit notes in Notes when you allow a bot to use Notes on this Mac. With System Events, Skyberga changes light or dark mode and the Dock when you ask.',
  },
  zh_TW: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica 僅為你允許在這台 Mac 上使用「行事曆」的機器人讀取和更改你的行事曆事件。',
    NSRemindersFullAccessUsageDescription:
      'Mexerica 僅為你允許在這台 Mac 上使用「提醒事項」的機器人讀取和更改你的提醒事項。',
    NSContactsUsageDescription:
      'Mexerica 僅為你允許在這台 Mac 上使用「聯絡人」的機器人搜尋聯絡人，且只包含你允許的欄位。',
    NSAppleEventsUsageDescription:
      'Mexerica 使用自動化在代理程式回合結束時通知 Computer Use，並在你允許機器人使用「備忘錄」時，在這台 Mac 上的「備忘錄」中搜尋和編輯備忘錄。透過 System Events，Skyberga 會在你要求時更改淺色或深色模式以及 Dock。',
  },
  zh_CN: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica 仅为你允许在此 Mac 上使用“日历”的机器人读取和更改你的日历事件。',
    NSRemindersFullAccessUsageDescription:
      'Mexerica 仅为你允许在此 Mac 上使用“提醒事项”的机器人读取和更改你的提醒事项。',
    NSContactsUsageDescription:
      'Mexerica 仅为你允许在此 Mac 上使用“通讯录”的机器人查找联系人，并且只包含你允许的字段。',
    NSAppleEventsUsageDescription:
      'Mexerica 使用自动化在智能体回合结束时通知 Computer Use，并在你允许机器人使用“备忘录”时，在此 Mac 上的“备忘录”中搜索和编辑备忘录。通过 System Events，Skyberga 会在你要求时更改浅色或深色模式以及 Dock。',
  },
  ja: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica は、この Mac でカレンダーの使用を許可したボットのためにのみ、カレンダーのイベントを読み取り、変更します。',
    NSRemindersFullAccessUsageDescription:
      'Mexerica は、この Mac でリマインダーの使用を許可したボットのためにのみ、リマインダーを読み取り、変更します。',
    NSContactsUsageDescription:
      'Mexerica は、この Mac で連絡先の使用を許可したボットのために、許可した項目だけで連絡先を検索します。',
    NSAppleEventsUsageDescription:
      'Mexerica は、エージェントのターンが終わったときに Computer Use に通知するため、またこの Mac でメモの使用をボットに許可したときにメモを検索・編集するために、オートメーションを使用します。System Events は、頼まれたときに Skyberga がライトモードやダークモードと Dock を変更するために使います。',
  },
  ko: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica는 이 Mac에서 캘린더 사용을 허용한 봇을 위해서만 캘린더 이벤트를 읽고 변경합니다.',
    NSRemindersFullAccessUsageDescription:
      'Mexerica는 이 Mac에서 미리 알림 사용을 허용한 봇을 위해서만 미리 알림을 읽고 변경합니다.',
    NSContactsUsageDescription:
      'Mexerica는 이 Mac에서 연락처 사용을 허용한 봇을 위해, 허용한 항목만으로 연락처를 검색합니다.',
    NSAppleEventsUsageDescription:
      'Mexerica는 에이전트의 차례가 끝나면 Computer Use에 알리고, 이 Mac에서 봇의 메모 사용을 허용하면 메모 앱에서 메모를 검색하고 편집하기 위해 자동화를 사용합니다. System Events로는 요청할 때 Skyberga가 라이트 또는 다크 모드와 Dock을 바꿉니다.',
  },
  th: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica อ่านและแก้ไขกิจกรรมในปฏิทินของคุณเฉพาะสำหรับบอทที่คุณอนุญาตให้ใช้ปฏิทินบน Mac เครื่องนี้',
    NSRemindersFullAccessUsageDescription:
      'Mexerica อ่านและแก้ไขการเตือนความจำของคุณเฉพาะสำหรับบอทที่คุณอนุญาตให้ใช้การเตือนความจำบน Mac เครื่องนี้',
    NSContactsUsageDescription:
      'Mexerica ค้นหารายชื่อติดต่อโดยใช้เฉพาะช่องข้อมูลที่คุณอนุญาต สำหรับบอทที่คุณอนุญาตให้ใช้รายชื่อบน Mac เครื่องนี้',
    NSAppleEventsUsageDescription:
      'Mexerica ใช้การทำงานอัตโนมัติเพื่อแจ้ง Computer Use เมื่อรอบของเอเจนต์สิ้นสุด และเพื่อค้นหาและแก้ไขโน้ตในแอปโน้ตเมื่อคุณอนุญาตให้บอทใช้โน้ตบน Mac เครื่องนี้ ส่วน System Events ใช้เมื่อคุณขอให้ Skyberga เปลี่ยนโหมดสว่างหรือมืดและ Dock',
  },
  id: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica membaca dan mengubah acara kalender Anda hanya untuk bot yang Anda izinkan menggunakan Kalender di Mac ini.',
    NSRemindersFullAccessUsageDescription:
      'Mexerica membaca dan mengubah pengingat Anda hanya untuk bot yang Anda izinkan menggunakan Pengingat di Mac ini.',
    NSContactsUsageDescription:
      'Mexerica mencari kontak, hanya dengan kolom yang Anda izinkan, untuk bot yang Anda izinkan menggunakan Kontak di Mac ini.',
    NSAppleEventsUsageDescription:
      'Mexerica menggunakan otomatisasi untuk memberi tahu Computer Use saat giliran agen selesai, serta untuk mencari dan mengedit catatan di Catatan saat Anda mengizinkan bot menggunakan Catatan di Mac ini. Dengan System Events, Skyberga mengubah mode terang atau gelap dan Dock saat Anda memintanya.',
  },
  es: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica lee y modifica los eventos de tu calendario solo para el bot al que permitas usar Calendario en este Mac.',
    NSRemindersFullAccessUsageDescription:
      'Mexerica lee y modifica tus recordatorios solo para el bot al que permitas usar Recordatorios en este Mac.',
    NSContactsUsageDescription:
      'Mexerica busca contactos, solo con los campos que permitas, para el bot al que permitas usar Contactos en este Mac.',
    NSAppleEventsUsageDescription:
      'Mexerica usa la automatización para avisar a Computer Use cuando termina el turno de un agente y para buscar y editar notas en Notas cuando permitas que un bot use Notas en este Mac. Con System Events, Skyberga cambia el modo claro u oscuro y el Dock cuando se lo pides.',
  },
  pt_BR: {
    NSCalendarsFullAccessUsageDescription:
      'O Mexerica lê e altera os eventos do seu calendário só para o bot que você permitir usar o Calendário neste Mac.',
    NSRemindersFullAccessUsageDescription:
      'O Mexerica lê e altera seus lembretes só para o bot que você permitir usar os Lembretes neste Mac.',
    NSContactsUsageDescription:
      'O Mexerica procura contatos, só com os campos que você permitir, para o bot que você permitir usar os Contatos neste Mac.',
    NSAppleEventsUsageDescription:
      'O Mexerica usa automação para avisar o Computer Use quando o turno de um agente termina e para procurar e editar notas no Notas quando você permitir que um bot use o Notas neste Mac. Com o System Events, a Skyberga muda o modo claro ou escuro e o Dock quando você pede.',
  },
  fr: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica lit et modifie les événements de votre calendrier uniquement pour le bot que vous autorisez à utiliser Calendrier sur ce Mac.',
    NSRemindersFullAccessUsageDescription:
      'Mexerica lit et modifie vos rappels uniquement pour le bot que vous autorisez à utiliser Rappels sur ce Mac.',
    NSContactsUsageDescription:
      'Mexerica recherche des contacts, avec uniquement les champs que vous autorisez, pour le bot que vous autorisez à utiliser Contacts sur ce Mac.',
    NSAppleEventsUsageDescription:
      'Mexerica utilise l’automatisation pour prévenir Computer Use à la fin du tour d’un agent, et pour rechercher et modifier des notes dans Notes lorsque vous autorisez un bot à utiliser Notes sur ce Mac. Avec System Events, Skyberga change le mode clair ou sombre et le Dock quand vous le demandez.',
  },
  es_AR: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica lee y cambia los eventos de tu calendario solo para el Bot al que le permitas usar Calendario en esta Mac.',
    NSRemindersFullAccessUsageDescription:
      'Mexerica lee y cambia tus recordatorios solo para el Bot al que le permitas usar Recordatorios en esta Mac.',
    NSContactsUsageDescription:
      'Mexerica busca contactos, solo con los campos que permitas, para el Bot al que le permitas usar Contactos en esta Mac.',
    NSAppleEventsUsageDescription:
      'Mexerica usa la automatización para avisarle a Computer Use cuando termina el turno de un Bot, y para buscar y editar notas en Notas cuando le permitís a un Bot usar Notas en esta Mac. Con System Events, Skyberga cambia el modo claro u oscuro y el Dock cuando se lo pedís.',
  },
  pt_PT: {
    NSCalendarsFullAccessUsageDescription:
      'O Mexerica lê e altera os eventos do seu calendário apenas para o Bot que autorizar a usar o Calendário neste Mac.',
    NSRemindersFullAccessUsageDescription:
      'O Mexerica lê e altera os seus lembretes apenas para o Bot que autorizar a usar os Lembretes neste Mac.',
    NSContactsUsageDescription:
      'O Mexerica procura contactos, só com os campos que autorizar, para o Bot que autorizar a usar os Contactos neste Mac.',
    NSAppleEventsUsageDescription:
      'O Mexerica usa a automatização para avisar o Computer Use quando termina a vez de um Bot, e para pesquisar e editar notas nas Notas quando autoriza um Bot a usar as Notas neste Mac. Com o System Events, a Skyberga muda o modo claro ou escuro e a Dock quando o pede.',
  },
  hi: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica आपके कैलेंडर इवेंट सिर्फ़ उस Bot के लिए पढ़ता और बदलता है जिसे आप इस Mac पर कैलेंडर इस्तेमाल करने देते हैं।',
    NSRemindersFullAccessUsageDescription:
      'Mexerica आपके रिमाइंडर सिर्फ़ उस Bot के लिए पढ़ता और बदलता है जिसे आप इस Mac पर रिमाइंडर इस्तेमाल करने देते हैं।',
    NSContactsUsageDescription:
      'Mexerica संपर्क खोजता है, सिर्फ़ उन फ़ील्ड के साथ जिनकी आप अनुमति देते हैं, उस Bot के लिए जिसे आप इस Mac पर संपर्क इस्तेमाल करने देते हैं।',
    NSAppleEventsUsageDescription:
      'Mexerica ऑटोमेशन का इस्तेमाल करता है ताकि किसी Bot की बारी खत्म होने पर Computer Use को बता सके, और जब आप किसी Bot को इस Mac पर नोट्स इस्तेमाल करने दें तो नोट्स में नोट खोज और बदल सके। System Events से Skyberga आपके कहने पर लाइट या डार्क मोड और Dock बदलता है।',
  },
  it: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica legge e modifica gli eventi del tuo calendario solo per il Bot a cui permetti di usare Calendario su questo Mac.',
    NSRemindersFullAccessUsageDescription:
      'Mexerica legge e modifica i tuoi promemoria solo per il Bot a cui permetti di usare Promemoria su questo Mac.',
    NSContactsUsageDescription:
      'Mexerica cerca i contatti, solo con i campi che permetti, per il Bot a cui permetti di usare Contatti su questo Mac.',
    NSAppleEventsUsageDescription:
      "Mexerica usa l'automazione per avvisare Computer Use quando finisce il turno di un Bot e per cercare e modificare note in Note quando permetti a un Bot di usare Note su questo Mac. Con System Events, Skyberga cambia la modalità chiara o scura e il Dock quando lo chiedi.",
  },
  bn: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica শুধু সেই Bot-এর জন্য আপনার ক্যালেন্ডারের ইভেন্ট পড়ে ও বদলায়, যাকে আপনি এই Mac-এ ক্যালেন্ডার ব্যবহার করতে দেন।',
    NSRemindersFullAccessUsageDescription:
      'Mexerica শুধু সেই Bot-এর জন্য আপনার রিমাইন্ডার পড়ে ও বদলায়, যাকে আপনি এই Mac-এ রিমাইন্ডার ব্যবহার করতে দেন।',
    NSContactsUsageDescription:
      'Mexerica শুধু আপনার অনুমতি দেওয়া ঘরগুলো দিয়ে পরিচিতি খোঁজে, সেই Bot-এর জন্য যাকে আপনি এই Mac-এ পরিচিতি ব্যবহার করতে দেন।',
    NSAppleEventsUsageDescription:
      'কোনো Bot-এর পালা শেষ হলে Computer Use-কে জানাতে, আর আপনি কোনো Bot-কে এই Mac-এ নোট ব্যবহার করতে দিলে নোটে নোট খুঁজতে ও সম্পাদনা করতে Mexerica অটোমেশন ব্যবহার করে। System Events দিয়ে আপনি বললে Skyberga লাইট বা ডার্ক মোড আর Dock বদলায়।',
  },
  ru: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica читает и меняет события календаря только для Bot, которому вы разрешили пользоваться Календарём на этом Mac.',
    NSRemindersFullAccessUsageDescription:
      'Mexerica читает и меняет напоминания только для Bot, которому вы разрешили пользоваться Напоминаниями на этом Mac.',
    NSContactsUsageDescription:
      'Mexerica ищет контакты, только по разрешённым вами полям, для Bot, которому вы разрешили пользоваться Контактами на этом Mac.',
    NSAppleEventsUsageDescription:
      'Mexerica использует автоматизацию, чтобы сообщать Computer Use о завершении хода Bot, а также искать и редактировать заметки в Заметках, когда вы разрешаете Bot пользоваться Заметками на этом Mac. Через System Events Skyberga по вашей просьбе меняет светлый или тёмный режим и Dock.',
  },
  ur: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica آپ کے کیلنڈر کے ایونٹس صرف اس Bot کے لیے پڑھتا اور بدلتا ہے جسے آپ اس Mac پر کیلنڈر استعمال کرنے دیتے ہیں۔',
    NSRemindersFullAccessUsageDescription:
      'Mexerica آپ کی یاد دہانیاں صرف اس Bot کے لیے پڑھتا اور بدلتا ہے جسے آپ اس Mac پر یاد دہانیاں استعمال کرنے دیتے ہیں۔',
    NSContactsUsageDescription:
      'Mexerica روابط تلاش کرتا ہے، صرف ان خانوں کے ساتھ جن کی آپ اجازت دیتے ہیں، اس Bot کے لیے جسے آپ اس Mac پر روابط استعمال کرنے دیتے ہیں۔',
    NSAppleEventsUsageDescription:
      'Mexerica آٹومیشن استعمال کرتا ہے تاکہ کسی Bot کی باری ختم ہونے پر Computer Use کو بتا سکے، اور جب آپ کسی Bot کو اس Mac پر نوٹس استعمال کرنے دیں تو نوٹس میں نوٹ تلاش اور ترمیم کر سکے۔ System Events کے ذریعے Skyberga آپ کے کہنے پر لائٹ یا ڈارک موڈ اور Dock بدلتا ہے۔',
  },
  gn: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica omoñe’ẽ ha omoambue ne calendario mba’e oikóva Bot reheguánte, remoneĩva oipuru hag̃ua Calendario ko Mac-pe.',
    NSRemindersFullAccessUsageDescription:
      'Mexerica omoñe’ẽ ha omoambue ne recordatorio Bot reheguánte, remoneĩva oipuru hag̃ua Recordatorios ko Mac-pe.',
    NSContactsUsageDescription:
      'Mexerica oheka contacto, umi campo remoneĩvante reheve, Bot-pe g̃uarã remoneĩva oipuru hag̃ua Contactos ko Mac-pe.',
    NSAppleEventsUsageDescription:
      'Mexerica oipuru automatización omomarandu hag̃ua Computer Use-pe opávo peteĩ Bot jere, ha oheka ha omoambue hag̃ua nota Notas-pe remoneĩvo peteĩ Bot-pe oipuru Notas ko Mac-pe. System Events rupive, Skyberga omoambue modo claro térã oscuro ha Dock rejerure vove.',
  },
  de: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica liest und ändert deine Kalenderereignisse nur für den Bot, dem du auf diesem Mac den Kalender erlaubst.',
    NSRemindersFullAccessUsageDescription:
      'Mexerica liest und ändert deine Erinnerungen nur für den Bot, dem du auf diesem Mac Erinnerungen erlaubst.',
    NSContactsUsageDescription:
      'Mexerica sucht Kontakte, nur mit den Feldern, die du erlaubst, für den Bot, dem du auf diesem Mac Kontakte erlaubst.',
    NSAppleEventsUsageDescription:
      'Mexerica nutzt Automatisierung, um Computer Use zu melden, wenn der Zug eines Bots endet, und um Notizen in Notizen zu suchen und zu bearbeiten, wenn du einem Bot auf diesem Mac Notizen erlaubst. Mit System Events ändert Skyberga auf deinen Wunsch den hellen oder dunklen Modus und das Dock.',
  },
  pl: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica odczytuje i zmienia wydarzenia w kalendarzu tylko dla Bota, któremu pozwolisz używać Kalendarza na tym Macu.',
    NSRemindersFullAccessUsageDescription:
      'Mexerica odczytuje i zmienia przypomnienia tylko dla Bota, któremu pozwolisz używać Przypomnień na tym Macu.',
    NSContactsUsageDescription:
      'Mexerica wyszukuje kontakty, tylko z dozwolonymi przez Ciebie polami, dla Bota, któremu pozwolisz używać Kontaktów na tym Macu.',
    NSAppleEventsUsageDescription:
      'Mexerica używa automatyzacji, aby powiadomić Computer Use o końcu tury Bota oraz aby wyszukiwać i edytować notatki w Notatkach, gdy pozwolisz Botowi używać Notatek na tym Macu. Przez System Events Skyberga na twoją prośbę zmienia jasny lub ciemny tryb i Dock.',
  },
  uk: {
    NSCalendarsFullAccessUsageDescription:
      'Mexerica читає й змінює події календаря лише для Bot, якому ви дозволили користуватися Календарем на цьому Mac.',
    NSRemindersFullAccessUsageDescription:
      'Mexerica читає й змінює нагадування лише для Bot, якому ви дозволили користуватися Нагадуваннями на цьому Mac.',
    NSContactsUsageDescription:
      'Mexerica шукає контакти, лише за дозволеними вами полями, для Bot, якому ви дозволили користуватися Контактами на цьому Mac.',
    NSAppleEventsUsageDescription:
      'Mexerica використовує автоматизацію, щоб повідомляти Computer Use про завершення ходу Bot, а також шукати й редагувати нотатки в Нотатках, коли ви дозволяєте Bot користуватися Нотатками на цьому Mac. Через System Events Skyberga на ваше прохання змінює світлий або темний режим і Dock.',
  },
}

/** One lproj's InfoPlist.strings, as the files under mac-info-plist/ hold it. */
export const infoPlistStrings = (descriptions) =>
  Object.entries(descriptions)
    .map(([key, text]) => `"${key}" = ${JSON.stringify(text)};\n`)
    .join('')
