// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const copy: Record<string, string> = {
  en: 'Watch a window',
  'pt-BR': 'Vigiar uma janela',
  'pt-PT': 'Vigiar uma janela',
  es: 'Vigilar una ventana',
  'es-AR': 'Vigilar una ventana',
  fr: 'Surveiller une fenêtre',
  de: 'Ein Fenster überwachen',
  it: 'Monitorare una finestra',
  pl: 'Obserwuj okno',
  ru: 'Наблюдать за окном',
  uk: 'Спостерігати за вікном',
  id: 'Pantau jendela',
  ja: 'ウインドウを監視',
  ko: '창 지켜보기',
  th: 'เฝ้าดูหน้าต่าง',
  'zh-CN': '监视窗口',
  'zh-TW': '監看視窗',
  hi: 'विंडो पर नज़र रखें',
  bn: 'উইন্ডোতে নজর রাখুন',
  ur: 'ونڈو کی نگرانی کریں',
  gn: 'Emaña peteĩ ovetãre',
}

export const watchSettingLabel = (locale: string) => copy[locale] ?? copy.en!

const controls: Record<string, readonly [string, string, string]> = {
  en: ['Start watching', 'Duration', 'Until'],
  'pt-BR': ['Vigiar janela', 'Duração', 'Até'],
  'pt-PT': ['Vigiar janela', 'Duração', 'Até'],
  es: ['Vigilar ventana', 'Duración', 'Hasta'],
  'es-AR': ['Vigilar ventana', 'Duración', 'Hasta'],
  fr: ['Surveiller', 'Durée', 'Jusqu’à'],
  de: ['Fenster überwachen', 'Dauer', 'Bis'],
  it: ['Avvia monitoraggio', 'Durata', 'Fino alle'],
  pl: ['Obserwuj okno', 'Czas', 'Do'],
  ru: ['Начать наблюдение', 'Длительность', 'До'],
  uk: ['Почати спостереження', 'Тривалість', 'До'],
  id: ['Mulai memantau', 'Durasi', 'Sampai'],
  ja: ['監視を開始', '時間', '終了時刻'],
  ko: ['지켜보기 시작', '시간', '종료 시간'],
  th: ['เริ่มเฝ้าดู', 'ระยะเวลา', 'ถึง'],
  'zh-CN': ['开始监视', '时长', '直到'],
  'zh-TW': ['開始監看', '時間', '直到'],
  hi: ['निगरानी शुरू करें', 'अवधि', 'तक'],
  bn: ['নজর রাখা শুরু করুন', 'সময়কাল', 'পর্যন্ত'],
  ur: ['نگرانی شروع کریں', 'مدت', 'تک'],
  gn: ['Eñepyrũ emaña', 'Aravo', 'Peve'],
}

export function watchControls(locale: string) {
  const [start, duration, until] = controls[locale] ?? controls.en!

  return { start, duration, until }
}
