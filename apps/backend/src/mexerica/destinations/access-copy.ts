// What the card says when a call gives someone a whole mailbox or calendar, or makes them an owner.
import type { SupportedLanguage } from '@/mexerica/error-copy'
import type { Access } from './handing'

export const GIVE: Record<SupportedLanguage, Record<Access | 'after', string>> = {
  en: {
    mailbox: 'Give {to} access to your whole mailbox?',
    calendar: 'Give {to} access to your whole calendar?',
    owner: 'Make {to} an owner, with full control?',
    after: 'If you approve, the Agent will not ask again to give it this access.',
  },
  'pt-BR': {
    mailbox: 'Dar a {to} acesso a toda a sua caixa de e-mail?',
    calendar: 'Dar a {to} acesso a toda a sua agenda?',
    owner: 'Dar a {to} a função de dono, com controle total?',
    after: 'Se aprovar, o Agente não pergunta de novo para dar esse acesso a ele.',
  },
  'pt-PT': {
    mailbox: 'Dar a {to} acesso a toda a sua caixa de correio?',
    calendar: 'Dar a {to} acesso a toda a sua agenda?',
    owner: 'Dar a {to} a função de proprietário, com controlo total?',
    after: 'Se aprovar, o Agente não volta a perguntar para lhe dar este acesso.',
  },
  es: {
    mailbox: '¿Dar a {to} acceso a todo tu buzón de correo?',
    calendar: '¿Dar a {to} acceso a todo tu calendario?',
    owner: '¿Dar a {to} la función de propietario, con control total?',
    after: 'Si la apruebas, el Agente no volverá a preguntar para darle este acceso.',
  },
  'es-AR': {
    mailbox: '¿Darle a {to} acceso a todo tu correo?',
    calendar: '¿Darle a {to} acceso a todo tu calendario?',
    owner: '¿Darle a {to} la función de propietario, con control total?',
    after: 'Si la aprobás, el Agente no vuelve a preguntar para darle este acceso.',
  },
  fr: {
    mailbox: 'Donner à {to} l’accès à toute votre boîte mail ?',
    calendar: 'Donner à {to} l’accès à tout votre agenda ?',
    owner: 'Donner à {to} le rôle de propriétaire, avec un contrôle total ?',
    after: 'Si vous approuvez, l’Agent ne redemandera plus pour lui donner cet accès.',
  },
  it: {
    mailbox: 'Dare a {to} accesso a tutta la tua casella e-mail?',
    calendar: 'Dare a {to} accesso a tutto il tuo calendario?',
    owner: 'Dare a {to} il ruolo di proprietario, con controllo totale?',
    after: 'Se approvi, l’Agente non lo chiederà più per dargli questo accesso.',
  },
  de: {
    mailbox: '{to} Zugriff auf dein ganzes Postfach geben?',
    calendar: '{to} Zugriff auf deinen ganzen Kalender geben?',
    owner: '{to} zum Eigentümer mit voller Kontrolle machen?',
    after: 'Wenn du zustimmst, fragt der Agent nicht mehr nach, bevor er ihr diesen Zugriff gibt.',
  },
  pl: {
    mailbox: 'Dać {to} dostęp do całej Twojej skrzynki e-mail?',
    calendar: 'Dać {to} dostęp do całego Twojego kalendarza?',
    owner: 'Nadać {to} rolę właściciela z pełną kontrolą?',
    after: 'Jeśli zatwierdzisz, Agent nie zapyta ponownie przed nadaniem mu tego dostępu.',
  },
  ru: {
    mailbox: 'Дать {to} доступ ко всему вашему почтовому ящику?',
    calendar: 'Дать {to} доступ ко всему вашему календарю?',
    owner: 'Сделать {to} владельцем с полным контролем?',
    after: 'Если вы одобрите, Агент больше не будет спрашивать, чтобы дать ему этот доступ.',
  },
  uk: {
    mailbox: 'Надати {to} доступ до всієї вашої поштової скриньки?',
    calendar: 'Надати {to} доступ до всього вашого календаря?',
    owner: 'Зробити {to} власником із повним контролем?',
    after: 'Якщо ви схвалите, Агент більше не питатиме, щоб надати їй цей доступ.',
  },
  hi: {
    mailbox: '{to} को आपके पूरे मेलबॉक्स तक पहुँच दें?',
    calendar: '{to} को आपके पूरे कैलेंडर तक पहुँच दें?',
    owner: '{to} को पूरे नियंत्रण के साथ मालिक बनाएँ?',
    after: 'मंज़ूरी देने पर एजेंट इस पते को यह पहुँच देने के लिए दोबारा नहीं पूछेगा।',
  },
  bn: {
    mailbox: '{to}-কে আপনার পুরো মেইলবক্সে অ্যাক্সেস দেবেন?',
    calendar: '{to}-কে আপনার পুরো ক্যালেন্ডারে অ্যাক্সেস দেবেন?',
    owner: '{to}-কে সম্পূর্ণ নিয়ন্ত্রণসহ মালিক করবেন?',
    after: 'অনুমোদন দিলে এজেন্ট এই ঠিকানাকে এই অ্যাক্সেস দিতে আর জিজ্ঞাসা করবে না।',
  },
  ur: {
    mailbox: '{to} کو آپ کے پورے میل باکس تک رسائی دیں؟',
    calendar: '{to} کو آپ کے پورے کیلنڈر تک رسائی دیں؟',
    owner: '{to} کو مکمل اختیار کے ساتھ مالک بنائیں؟',
    after: 'منظوری دینے پر ایجنٹ اس پتے کو یہ رسائی دینے کے لیے دوبارہ نہیں پوچھے گا۔',
  },
  gn: {
    mailbox: '¿Eme’ẽ {to}-pe acceso opa ne correo-pe?',
    calendar: '¿Eme’ẽ {to}-pe acceso opa ne calendario-pe?',
    owner: '¿Emoĩ {to} ijára ramo, control total reheve?',
    after: 'Remoneĩramo, Agente noporanduvéima ome’ẽ hag̃ua ichupe ko acceso.',
  },
  id: {
    mailbox: 'Beri {to} akses ke seluruh kotak email Anda?',
    calendar: 'Beri {to} akses ke seluruh kalender Anda?',
    owner: 'Jadikan {to} pemilik dengan kendali penuh?',
    after: 'Jika disetujui, Agen tidak akan bertanya lagi untuk memberi akses ini ke alamat ini.',
  },
  ja: {
    mailbox: '{to} にあなたのメールボックス全体へのアクセスを許可しますか？',
    calendar: '{to} にあなたのカレンダー全体へのアクセスを許可しますか？',
    owner: '{to} をすべて操作できるオーナーにしますか？',
    after: '承認すると、エージェントはこの宛先にこのアクセスを与えることについて再び確認しません。',
  },
  ko: {
    mailbox: '{to}에 내 메일함 전체에 대한 접근 권한을 줄까요?',
    calendar: '{to}에 내 캘린더 전체에 대한 접근 권한을 줄까요?',
    owner: '{to}에 모든 것을 제어하는 소유자 역할을 줄까요?',
    after: '승인하면 에이전트가 이 주소에 이 권한을 줄 때 다시 묻지 않습니다.',
  },
  th: {
    mailbox: 'ให้ {to} เข้าถึงกล่องอีเมลทั้งหมดของคุณไหม',
    calendar: 'ให้ {to} เข้าถึงปฏิทินทั้งหมดของคุณไหม',
    owner: 'ให้ {to} เป็นเจ้าของที่ควบคุมได้ทั้งหมดไหม',
    after: 'หากอนุมัติ เอเจนต์จะไม่ถามอีกเมื่อให้สิทธิ์นี้แก่ที่อยู่นี้',
  },
  'zh-Hans': {
    mailbox: '允许 {to} 访问你的整个邮箱？',
    calendar: '允许 {to} 访问你的整个日历？',
    owner: '将 {to} 设为拥有完全控制权的所有者？',
    after: '批准后，智能体授予此地址这项权限时不会再询问。',
  },
  'zh-Hant': {
    mailbox: '允許 {to} 存取你的整個信箱？',
    calendar: '允許 {to} 存取你的整個行事曆？',
    owner: '將 {to} 設為擁有完整控制權的擁有者？',
    after: '核准後，智慧體授予此地址這項權限時不會再詢問。',
  },
}
