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
