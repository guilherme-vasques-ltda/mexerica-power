import type { Locale } from '../../i18n/languages'

/**
 * What `Intl` does not know about how people write a day or an hour. Alternatives are split
 * by `|`, without accents in Latin script, since the reader folds the text the same way.
 */
export type QuickDateWords = {
  /** Extra names of today, tomorrow and the day after. */
  near?: readonly [today: string, tomorrow: string, after: string]
  /** Extra names of the week days, from Sunday, split by commas. */
  days?: string
  /** Short names `Intl` lacks, from Sunday; `null` when short names are too ambiguous. */
  short?: readonly string[] | null
  /** Words that only link the day or the hour to the sentence, removed with them. */
  on?: string
  at?: string
  /** Particles written after the day or the hour. */
  after?: string
  /** Before a day: another day, a habit or a list, so nothing is read. */
  notDay?: string
  /** Before an hour: a duration, so nothing is read. */
  notHour?: string
  /** Anywhere: the sentence names a date this reader does not know. */
  otherDate?: string
  morning?: string
  afternoon?: string
  night?: string
  /** What follows the number of an hour; `softUnit` also counts things or durations. */
  unit?: string
  softUnit?: string
  /** No spaces between words. */
  glued?: true
  /** `am` is a common word here, so `3 am` is not an hour. */
  noAmPm?: true
}

const pt: QuickDateWords = {
  days: ',segunda,terca,quarta,quinta,sexta,',
  on: 'na|no|para|pra|ate|ate a|ate o',
  at: 'as|ate as|para as|pras|pelas|la pelas',
  notDay:
    'de|da|do|e|ou|a cada|cada|toda|todas|todo|todos|proxima|proximo|ultima|ultimo|outra|outro|primeira|primeiro',
  notHour: 'de|por|em|durante|cada|ha|mais|menos|das',
  otherDate: 'dia|dias|semana|semanas|mes|meses|ano|anos',
  morning: 'da manha',
  afternoon: 'da tarde',
  night: 'da noite',
  unit: 'h|hs|hrs',
}

const es: QuickDateWords = {
  on: 'el|para el|para|hasta el|hasta',
  at: 'a las|a la|hasta las|para las',
  notDay:
    'de|del|la|esta|y|e|o|u|cada|los|todos los|proximo|el proximo|ultimo|primer|otro|buena|de la',
  notHour: 'de|por|en|durante|cada|hace|mas|menos|unas',
  otherDate: 'dia|dias|semana|semanas|mes|meses|ano|anos',
  morning: 'de la manana',
  afternoon: 'de la tarde',
  night: 'de la noche',
  unit: 'h|hs|hrs',
}

export const QUICK_DATE_WORDS: Record<Locale, QuickDateWords> = {
  en: {
    near: ['', '', 'the day after tomorrow|day after tomorrow'],
    short: ['', '', 'tues', 'weds', 'thur|thurs', '', ''],
    on: 'on|by|until|for|this',
    at: 'at|by|until',
    notDay: 'of|and|or|every|each|next|last|all|first|black|good|than',
    notHour: 'for|in|within|every|each|per|of|over',
    otherDate: 'day|days|week|weeks|month|months|year|years',
    morning: 'in the morning',
    afternoon: 'in the afternoon',
    night: 'in the evening|at night',
    unit: 'h',
  },
  'pt-BR': pt,
  'pt-PT': pt,
  es,
  'es-AR': es,
  fr: {
    on: "ce|pour|avant|jusqu'a|d'ici",
    at: "a|avant|vers|jusqu'a",
    notDay: 'le|de|du|et|ou|chaque|tous les|prochain|dernier|premier|autre',
    notHour: 'de|en|pendant|chaque|toutes les|par|dans|depuis|plus',
    otherDate: 'jour|jours|semaine|semaines|mois|an|ans|annee',
    morning: 'du matin',
    afternoon: "de l'apres-midi",
    night: 'du soir',
    unit: 'h',
  },
  it: {
    on: 'per|entro|questo|questa',
    at: 'alle|entro le|per le|verso le',
    notDay: 'il|la|di|del|e|o|ogni|tutti i|prossimo|prossima|scorso|scorsa|primo|ultimo|a',
    notHour: 'di|per|in|ogni|da|tra|fra',
    otherDate: 'giorno|giorni|settimana|settimane|mese|mesi|anno|anni',
    morning: 'di mattina|del mattino',
    afternoon: 'del pomeriggio|di pomeriggio',
    night: 'di sera',
    unit: 'h',
  },
  de: {
    days: ',,,,,,sonnabend',
    on: 'am|bis|fur|diesen',
    at: 'um|bis|gegen|ab',
    notDay:
      'jeden|jeder|nachsten|nachster|letzten|letzter|und|oder|von|vom|den|der|guten|heute|gestern|ersten|sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag|am fruhen',
    notHour: 'fur|in|von|alle|seit|nach|pro',
    otherDate: 'tag|tage|tagen|woche|wochen|monat|monate|monaten|jahr|jahre|jahren',
    morning: 'morgens|vormittags',
    afternoon: 'nachmittags',
    night: 'abends',
    unit: 'uhr',
    softUnit: 'h',
    noAmPm: true,
  },
  pl: {
    near: ['dzis', '', ''],
    days: 'niedziele,,,srode,,,sobote',
    on: 'w|we|na|do|ta',
    at: 'o|do|na|okolo',
    notDay:
      'i|lub|albo|co|kazdy|kazda|nastepny|nastepna|zeszly|zeszla|ostatni|od|przyszly|przyszla',
    notHour: 'przez|co|w|za|od|po',
    otherDate: 'dzien|dni|tydzien|tygodni|tygodnie|tygodniu|miesiac|miesiace|miesiacu|rok|lat',
    morning: 'rano',
    afternoon: 'po poludniu',
    night: 'wieczorem',
    unit: 'h',
    softUnit: 'godz',
  },
  ru: {
    days: ',,,среду,,пятницу,субботу',
    on: 'в|во|на|к|до|эту|этот',
    at: 'в|к|до|около',
    notDay: 'и|или|каждый|каждую|каждое|следующий|следующую|следующее|прошлый|прошлую|с|по|от',
    notHour: 'на|через|за|каждые|по|с',
    otherDate: 'день|дня|дней|неделя|неделю|недели|неделе|месяц|месяца|месяцев|год|года|лет',
    morning: 'утра',
    afternoon: 'дня',
    night: 'вечера',
    softUnit: 'ч|часа|часов',
  },
  uk: {
    days: "неділю,,,середу,,п'ятницю,суботу",
    on: 'в|у|на|до|цю|цей',
    at: 'о|об|в|у|до|близько',
    notDay: 'і|й|та|або|чи|кожен|кожний|кожну|кожної|наступний|наступну|минулий|минулу|з|по|від',
    notHour: 'на|через|за|кожні|по|з',
    otherDate: 'день|дня|дні|днів|тиждень|тижні|тижня|місяць|місяці|місяців|рік|роки|років',
    morning: 'ранку',
    afternoon: 'дня',
    night: 'вечора',
    softUnit: 'год|годині',
  },
  id: {
    days: ",,,,,jum'at,",
    on: 'hari|pada|pada hari|sampai|untuk',
    at: 'jam|pukul|sampai',
    notDay: 'dan|atau|setiap|tiap|satu|se|akhir|dua|beberapa|per|dari',
    notHour: 'selama|setiap|tiap|dalam|dari',
    otherDate: 'tanggal|bulan|tahun|pekan|minggu depan|minggu ini',
    morning: 'pagi',
    afternoon: 'siang|sore',
    night: 'malam',
    unit: 'h',
  },
  ja: {
    near: ['きょう', 'あした|あす', 'あさって'],
    days: '日曜,月曜,火曜,水曜,木曜,金曜,土曜',
    short: null,
    after: 'までに|まで|には|に|の|は',
    notDay: '毎週|来週|先週|再来週|次の|と|や|か|第\\d',
    notHour: '毎日|約',
    otherDate: '来週|来月|再来週|毎日|毎週|\\d+日',
    morning: '午前|朝',
    afternoon: '午後',
    night: '夜',
    unit: '時(?!間)',
    glued: true,
  },
  'zh-CN': {
    near: ['今日', '明日', ''],
    days: '周日|星期天|礼拜天,周一|礼拜一,周二|礼拜二,周三|礼拜三,周四|礼拜四,周五|礼拜五,周六|礼拜六',
    short: null,
    at: '在|于',
    after: '之前|前',
    notDay: '每|每个|下|下个|上|上个|大|和|或|到|至',
    notHour: '每天|约',
    otherDate: '下周|下星期|下个月|每天|每周|\\d+[日号]',
    morning: '上午|早上|凌晨',
    afternoon: '下午|中午',
    night: '晚上',
    softUnit: '点|时',
    glued: true,
  },
  'zh-TW': {
    near: ['今日', '明日', ''],
    days: '週日|星期天|禮拜天,週一|禮拜一,週二|禮拜二,週三|禮拜三,週四|禮拜四,週五|禮拜五,週六|禮拜六',
    short: null,
    at: '在|於',
    after: '之前|前',
    notDay: '每|每個|下|下個|上|上個|大|和|或|到|至',
    notHour: '每天|約',
    otherDate: '下週|下星期|下個月|每天|每週|\\d+[日號]',
    morning: '上午|早上|凌晨',
    afternoon: '下午|中午',
    night: '晚上',
    softUnit: '點|時',
    glued: true,
  },
  ko: {
    near: ['', '', '내일모레'],
    short: null,
    after: '까지|에는|에|은|는',
    notDay: '매주|매|다음|다음주|다음 주|지난|지난주|지난 주|이나|또는|와|과',
    notHour: '매일|약',
    otherDate: '다음주|다음 주|다음달|다음 달|매일|매주|\\d+일',
    morning: '오전|아침',
    afternoon: '오후',
    night: '밤|저녁',
    unit: '시',
  },
  th: {
    near: ['', 'วันพรุ่งนี้', 'มะรืน'],
    days: ',,,,วันพฤหัส,,',
    short: null,
    at: 'เวลา|ตอน',
    on: 'ใน|ภายใน',
    notDay: 'ทุก|และ|หรือ',
    notHour: 'ทุก',
    otherDate: 'สัปดาห์|เดือน|วันที่|ทุกวัน',
    unit: 'น\\.',
    glued: true,
  },
  hi: {
    days: 'इतवार,,,,बृहस्पतिवार,,',
    on: 'इस',
    after: 'को|तक|के लिए',
    notDay: 'हर|प्रत्येक|अगले|पिछले|और|या',
    notHour: 'हर',
    otherDate: 'दिन|हफ़्ते|हफ्ते|सप्ताह|महीने|महीना|साल|तारीख',
    morning: 'सुबह',
    afternoon: 'दोपहर|शाम',
    night: 'रात',
    unit: 'बजे',
  },
  bn: {
    near: ['', 'কাল|আগামী কাল', 'পরশু'],
    days: 'রবিবারে|রোববার,সোমবারে,মঙ্গলবারে,বুধবারে,বৃহস্পতিবারে,শুক্রবারে,শনিবারে',
    on: 'এই',
    after: 'পর্যন্ত|এর মধ্যে',
    notDay: 'প্রতি|প্রত্যেক|গত|এবং|ও|বা|পরের',
    notHour: 'প্রতি',
    otherDate: 'দিন|সপ্তাহ|সপ্তাহে|মাস|মাসে|বছর|তারিখ',
    morning: 'সকাল',
    afternoon: 'দুপুর|বিকাল|বিকেল|সন্ধ্যা',
    night: 'রাত',
    softUnit: 'টা|টায়',
  },
  ur: {
    near: ['', 'کل', 'پرسوں'],
    on: 'اس',
    after: 'کو|تک|کے لیے',
    notDay: 'ہر|اگلے|پچھلے|اور|یا|ایک|دو|اگلا|پچھلا|پورا|پورے',
    notHour: 'ہر',
    otherDate: 'دن|ہفتے|مہینے|مہینہ|سال|تاریخ',
    morning: 'صبح',
    afternoon: 'دوپہر|شام',
    night: 'رات',
    unit: 'بجے',
  },
  gn: {
    near: ['ko arape|ko ara|koara', "ko'ero", ''],
    days: 'aratei,arakoi,araapy,ararundy,arapo,arapotei,arapokoi',
    short: null,
    at: 'a las',
    after: 'pe|peve',
    notDay: 'opa|ha|tera',
    otherDate: 'jasy|arapokoindy|ary',
    unit: 'h|hs',
  },
}
