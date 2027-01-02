const english = [
  'Ready',
  'Thinking',
  'Change or remove key',
  'Only filtered screen labels go to TypeSafe. Never what you typed.',
] as const

const copy: Record<string, readonly string[]> = {
  en: english,
  'pt-br': [
    'Pronto',
    'Pensando',
    'Trocar ou remover chave',
    'Só os rótulos filtrados da tela vão para a TypeSafe. O que você digitou nunca é enviado.',
  ],
  es: [
    'Listo',
    'Pensando',
    'Cambiar o eliminar clave',
    'Solo las etiquetas filtradas de la pantalla van a TypeSafe. Nunca lo que escribiste.',
  ],
  fr: [
    'Prêt',
    'Réflexion',
    'Remplacer ou supprimer la clé',
    'Seuls les libellés filtrés de l’écran vont à TypeSafe, jamais votre saisie.',
  ],
  id: [
    'Siap',
    'Berpikir',
    'Ganti atau hapus kunci',
    'Hanya label layar yang disaring yang dikirim ke TypeSafe, bukan yang Anda ketik.',
  ],
  ja: [
    '準備完了',
    '考え中',
    'キーを変更または削除',
    'TypeSafe に送るのは絞り込んだ画面ラベルだけです。入力した内容は送信しません。',
  ],
  ko: [
    '준비됨',
    '생각 중',
    '키 변경 또는 삭제',
    '필터링된 화면 레이블만 TypeSafe로 전송합니다. 입력한 내용은 보내지 않습니다.',
  ],
  th: [
    'พร้อม',
    'กำลังคิด',
    'เปลี่ยนหรือลบคีย์',
    'ส่งเฉพาะป้ายกำกับบนหน้าจอที่ผ่านการกรองไปยัง TypeSafe ไม่ส่งสิ่งที่คุณพิมพ์',
  ],
  'zh-cn': [
    '就绪',
    '思考中',
    '更换或移除密钥',
    '仅将筛选后的屏幕标签发送给 TypeSafe，不发送您输入的内容。',
  ],
  'zh-tw': [
    '就緒',
    '思考中',
    '更換或移除金鑰',
    '只將篩選後的螢幕標籤傳送給 TypeSafe，不傳送您輸入的內容。',
  ],
  'pt-pt': [
    'Pronto',
    'A pensar',
    'Alterar ou remover a chave',
    'Só os rótulos filtrados do ecrã vão para a TypeSafe. O que escreveu nunca é enviado.',
  ],
  it: [
    'Pronto',
    'Sta pensando',
    'Cambia o rimuovi la chiave',
    'Solo le etichette filtrate dello schermo vanno a TypeSafe, mai ciò che hai scritto.',
  ],
  de: [
    'Bereit',
    'Denkt nach',
    'Schlüssel ändern oder entfernen',
    'Nur gefilterte Beschriftungen vom Bildschirm gehen an TypeSafe, nie das, was du geschrieben hast.',
  ],
  pl: [
    'Gotowe',
    'Myślę',
    'Zmień lub usuń klucz',
    'Do TypeSafe trafiają tylko przefiltrowane etykiety z ekranu, nigdy to, co wpisujesz.',
  ],
  ru: [
    'Готово',
    'Думаю',
    'Изменить или удалить ключ',
    'В TypeSafe отправляются только отфильтрованные подписи с экрана, но не то, что вы ввели.',
  ],
  uk: [
    'Готово',
    'Думаю',
    'Змінити або видалити ключ',
    'До TypeSafe надсилаються лише відфільтровані підписи з екрана, але не те, що ви ввели.',
  ],
  hi: [
    'तैयार',
    'सोच रहा है',
    'कुंजी बदलें या हटाएँ',
    'TypeSafe को सिर्फ़ छने हुए स्क्रीन लेबल जाते हैं। आपका टाइप किया हुआ कभी नहीं।',
  ],
  bn: [
    'প্রস্তুত',
    'ভাবছে',
    'কী বদলান বা সরান',
    'TypeSafe-এ শুধু বাছাই করা স্ক্রিনের লেবেল যায়। আপনি যা টাইপ করেছেন তা কখনও নয়।',
  ],
  ur: [
    'تیار',
    'سوچ رہا ہے',
    'کلید بدلیں یا ہٹائیں',
    'TypeSafe کو صرف چھانے ہوئے اسکرین لیبل جاتے ہیں، آپ کا ٹائپ کیا ہوا کبھی نہیں۔',
  ],
  gn: [
    'Oĩma',
    'Ojepy’amongeta hína',
    'Emoambue térã eipe’a pe llave',
    'TypeSafe-pe oho umi pantálla réra oñembogua va’ekue añoite, araka’eve pe rehai va’ekue.',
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
