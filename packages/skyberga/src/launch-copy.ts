const english = [
  'Open Skyberga',
  'Ready',
  'Thinking',
  'Change or remove key',
  'Only filtered screen labels go to TypeSafe. Never what you typed.',
] as const

const copy: Record<string, readonly string[]> = {
  en: english,
  'pt-br': [
    'Abrir Skyberga',
    'Pronto',
    'Pensando',
    'Trocar ou remover chave',
    'Só os rótulos filtrados da tela vão para a TypeSafe. O que você digitou nunca é enviado.',
  ],
  es: [
    'Abrir Skyberga',
    'Listo',
    'Pensando',
    'Cambiar o eliminar clave',
    'Solo las etiquetas filtradas de la pantalla van a TypeSafe. Nunca lo que escribiste.',
  ],
  fr: [
    'Ouvrir Skyberga',
    'Prêt',
    'Réflexion',
    'Remplacer ou supprimer la clé',
    'Seuls les libellés filtrés de l’écran vont à TypeSafe, jamais votre saisie.',
  ],
  id: [
    'Buka Skyberga',
    'Siap',
    'Berpikir',
    'Ganti atau hapus kunci',
    'Hanya label layar yang disaring yang dikirim ke TypeSafe, bukan yang Anda ketik.',
  ],
  ja: [
    'Skybergaを開く',
    '準備完了',
    '考え中',
    'キーを変更または削除',
    'TypeSafe に送るのは絞り込んだ画面ラベルだけです。入力した内容は送信しません。',
  ],
  ko: [
    'Skyberga 열기',
    '준비됨',
    '생각 중',
    '키 변경 또는 삭제',
    '필터링된 화면 레이블만 TypeSafe로 전송합니다. 입력한 내용은 보내지 않습니다.',
  ],
  th: [
    'เปิด Skyberga',
    'พร้อม',
    'กำลังคิด',
    'เปลี่ยนหรือลบคีย์',
    'ส่งเฉพาะป้ายกำกับบนหน้าจอที่ผ่านการกรองไปยัง TypeSafe ไม่ส่งสิ่งที่คุณพิมพ์',
  ],
  'zh-cn': [
    '打开 Skyberga',
    '就绪',
    '思考中',
    '更换或移除密钥',
    '仅将筛选后的屏幕标签发送给 TypeSafe，不发送您输入的内容。',
  ],
  'zh-tw': [
    '開啟 Skyberga',
    '就緒',
    '思考中',
    '更換或移除金鑰',
    '只將篩選後的螢幕標籤傳送給 TypeSafe，不傳送您輸入的內容。',
  ],
}

export function launchText(locale: string, key: (typeof english)[number]): string {
  const tag = locale.toLowerCase()
  const language = tag.split('-')[0]!

  return (
    (copy[tag] ??
      copy[language] ??
      (language === 'pt' ? copy['pt-br'] : language === 'zh' ? copy['zh-cn'] : english))?.[
      english.indexOf(key)
    ] ?? key
  )
}
