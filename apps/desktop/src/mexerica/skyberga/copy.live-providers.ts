import type { Locale } from '../../i18n/languages.ts'

// The Live providers added after contract 1.4, in every app locale (English key).
export const LIVE_PROVIDERS_PT_BR = {
  'Natural conversation (beta)': 'Conversa natural (beta)',
  'GPT-Live 1.2': 'GPT-Live 1.2',
  'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
    'O Gemini Live Duplex ouve, vê e fala ao mesmo tempo. É otimizado para inglês: em outros idiomas a qualidade pode variar. Custa mais, cerca de US$ 0,11 por minuto com a tela, cobrado até no silêncio. Só com a sua chave.',
  'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
    'Conversa por voz da OpenAI que ouve enquanto fala. Só voz: a tela não vai para ela aqui. Só com a sua chave.',
  'Only with your own key.': 'Só com a sua chave.',
  'Add the key in Settings. This option works only with your own key.':
    'Adicione a chave em Configurações. Esta opção funciona só com a sua chave.',
  'Natural conversation (beta) has no key': 'A Conversa natural (beta) está sem chave',
  'Google refused the key for Natural conversation (beta)':
    'O Google recusou a chave da Conversa natural (beta)',
  'Natural conversation (beta) disconnected': 'A Conversa natural (beta) desconectou',
  'GPT-Live 1.2 has no key': 'O GPT-Live 1.2 está sem chave',
  'OpenAI refused the GPT-Live 1.2 key': 'A OpenAI recusou a chave do GPT-Live 1.2',
  'GPT-Live 1.2 disconnected': 'O GPT-Live 1.2 desconectou',
} as const

export type LiveProvidersKey = keyof typeof LIVE_PROVIDERS_PT_BR

export const LIVE_PROVIDERS_LOCALES: Record<
  Exclude<Locale, 'en'>,
  Record<LiveProvidersKey, string>
> = {
  'pt-BR': LIVE_PROVIDERS_PT_BR,
  es: {
    'Natural conversation (beta)': 'Conversación natural (beta)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex escucha, ve y habla al mismo tiempo. Está optimizado para inglés: en otros idiomas la calidad puede variar. Cuesta más, unos US$ 0,11 por minuto con la pantalla, cobrado incluso en silencio. Solo con tu propia clave.',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'Conversación por voz de OpenAI que escucha mientras habla. Solo voz: la pantalla no se le envía aquí. Solo con tu propia clave.',
    'Only with your own key.': 'Solo con tu propia clave.',
    'Add the key in Settings. This option works only with your own key.':
      'Agrega la clave en Ajustes. Esta opción funciona solo con tu propia clave.',
    'Natural conversation (beta) has no key': 'Conversación natural (beta) no tiene clave',
    'Google refused the key for Natural conversation (beta)':
      'Google rechazó la clave de Conversación natural (beta)',
    'Natural conversation (beta) disconnected': 'Conversación natural (beta) se desconectó',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 no tiene clave',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI rechazó la clave de GPT-Live 1.2',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 se desconectó',
  },
  fr: {
    'Natural conversation (beta)': 'Conversation naturelle (bêta)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex écoute, voit et parle en même temps. Il est optimisé pour l’anglais : dans d’autres langues, la qualité peut varier. Il coûte plus cher, environ 0,11 US$ par minute avec l’écran, facturé même en silence. Uniquement avec votre propre clé.',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'Conversation vocale d’OpenAI qui écoute pendant qu’elle parle. Voix seulement : l’écran ne lui est pas envoyé ici. Uniquement avec votre propre clé.',
    'Only with your own key.': 'Uniquement avec votre propre clé.',
    'Add the key in Settings. This option works only with your own key.':
      'Ajoutez la clé dans Réglages. Cette option fonctionne uniquement avec votre propre clé.',
    'Natural conversation (beta) has no key': 'Conversation naturelle (bêta) n’a pas de clé',
    'Google refused the key for Natural conversation (beta)':
      'Google a refusé la clé de Conversation naturelle (bêta)',
    'Natural conversation (beta) disconnected': 'Conversation naturelle (bêta) s’est déconnectée',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 n’a pas de clé',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI a refusé la clé de GPT-Live 1.2',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 s’est déconnecté',
  },
  'zh-TW': {
    'Natural conversation (beta)': '自然對話（測試版）',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex 能同時聆聽、觀看和說話。它針對英文最佳化，其他語言的品質可能不一。費用較高，含螢幕約每分鐘 0.11 美元，靜默時也計費。僅限使用你自己的金鑰。',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'OpenAI 的語音對話，說話時也在聆聽。僅語音：這裡不會把螢幕傳給它。僅限使用你自己的金鑰。',
    'Only with your own key.': '僅限使用你自己的金鑰。',
    'Add the key in Settings. This option works only with your own key.':
      '請到「設定」新增金鑰。此選項僅能使用你自己的金鑰。',
    'Natural conversation (beta) has no key': '自然對話（測試版）沒有金鑰',
    'Google refused the key for Natural conversation (beta)':
      'Google 拒絕了自然對話（測試版）的金鑰',
    'Natural conversation (beta) disconnected': '自然對話（測試版）已中斷連線',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 沒有金鑰',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI 拒絕了 GPT-Live 1.2 的金鑰',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 已中斷連線',
  },
  'zh-CN': {
    'Natural conversation (beta)': '自然对话（测试版）',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex 能同时聆听、观看和说话。它针对英语优化，其他语言的质量可能不一。费用更高，含屏幕约每分钟 0.11 美元，静默时也计费。仅限使用你自己的密钥。',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'OpenAI 的语音对话，说话时也在聆听。仅语音：这里不会把屏幕发给它。仅限使用你自己的密钥。',
    'Only with your own key.': '仅限使用你自己的密钥。',
    'Add the key in Settings. This option works only with your own key.':
      '请在“设置”中添加密钥。此选项仅能使用你自己的密钥。',
    'Natural conversation (beta) has no key': '自然对话（测试版）没有密钥',
    'Google refused the key for Natural conversation (beta)':
      'Google 拒绝了自然对话（测试版）的密钥',
    'Natural conversation (beta) disconnected': '自然对话（测试版）已断开连接',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 没有密钥',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI 拒绝了 GPT-Live 1.2 的密钥',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 已断开连接',
  },
  ja: {
    'Natural conversation (beta)': '自然な会話（ベータ）',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex は聞く・見る・話すを同時に行います。英語向けに最適化されており、他の言語では品質が変わることがあります。費用は高めで、画面ありで 1 分あたり約 0.11 米ドル、無音の間も課金されます。自分のキーでのみ使えます。',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      '話しながら聞き取る OpenAI の音声会話です。音声のみ：ここでは画面は送られません。自分のキーでのみ使えます。',
    'Only with your own key.': '自分のキーでのみ使えます。',
    'Add the key in Settings. This option works only with your own key.':
      '「設定」でキーを追加してください。このオプションは自分のキーでのみ使えます。',
    'Natural conversation (beta) has no key': '自然な会話（ベータ）のキーがありません',
    'Google refused the key for Natural conversation (beta)':
      'Google が自然な会話（ベータ）のキーを拒否しました',
    'Natural conversation (beta) disconnected': '自然な会話（ベータ）の接続が切れました',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 のキーがありません',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI が GPT-Live 1.2 のキーを拒否しました',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 の接続が切れました',
  },
  ko: {
    'Natural conversation (beta)': '자연스러운 대화(베타)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex는 듣고, 보고, 말하기를 동시에 합니다. 영어에 최적화되어 있어 다른 언어에서는 품질이 다를 수 있습니다. 비용이 더 들며 화면 포함 분당 약 0.11달러이고, 조용할 때도 청구됩니다. 내 키로만 사용할 수 있습니다.',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      '말하는 동안에도 듣는 OpenAI 음성 대화입니다. 음성 전용: 여기서는 화면이 전송되지 않습니다. 내 키로만 사용할 수 있습니다.',
    'Only with your own key.': '내 키로만 사용할 수 있습니다.',
    'Add the key in Settings. This option works only with your own key.':
      '설정에서 키를 추가하세요. 이 옵션은 내 키로만 사용할 수 있습니다.',
    'Natural conversation (beta) has no key': '자연스러운 대화(베타)에 키가 없습니다',
    'Google refused the key for Natural conversation (beta)':
      'Google이 자연스러운 대화(베타)의 키를 거부했습니다',
    'Natural conversation (beta) disconnected': '자연스러운 대화(베타) 연결이 끊어졌습니다',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2에 키가 없습니다',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI가 GPT-Live 1.2 키를 거부했습니다',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 연결이 끊어졌습니다',
  },
  th: {
    'Natural conversation (beta)': 'การสนทนาแบบเป็นธรรมชาติ (เบต้า)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex ฟัง มอง และพูดได้พร้อมกัน ปรับมาสำหรับภาษาอังกฤษ คุณภาพในภาษาอื่นอาจแตกต่างกัน ค่าใช้จ่ายสูงกว่า ประมาณ 0.11 ดอลลาร์สหรัฐต่อนาทีเมื่อส่งหน้าจอ และคิดเงินแม้ตอนเงียบ ใช้ได้กับคีย์ของคุณเท่านั้น',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'การสนทนาด้วยเสียงของ OpenAI ที่ฟังไปพร้อมกับพูด เฉพาะเสียง: ที่นี่จะไม่ส่งหน้าจอไปให้ ใช้ได้กับคีย์ของคุณเท่านั้น',
    'Only with your own key.': 'ใช้ได้กับคีย์ของคุณเท่านั้น',
    'Add the key in Settings. This option works only with your own key.':
      'เพิ่มคีย์ในการตั้งค่า ตัวเลือกนี้ใช้ได้กับคีย์ของคุณเท่านั้น',
    'Natural conversation (beta) has no key': 'การสนทนาแบบเป็นธรรมชาติ (เบต้า) ยังไม่มีคีย์',
    'Google refused the key for Natural conversation (beta)':
      'Google ปฏิเสธคีย์ของการสนทนาแบบเป็นธรรมชาติ (เบต้า)',
    'Natural conversation (beta) disconnected':
      'การสนทนาแบบเป็นธรรมชาติ (เบต้า) ตัดการเชื่อมต่อแล้ว',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 ยังไม่มีคีย์',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI ปฏิเสธคีย์ของ GPT-Live 1.2',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 ตัดการเชื่อมต่อแล้ว',
  },
  id: {
    'Natural conversation (beta)': 'Percakapan alami (beta)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex mendengar, melihat, dan berbicara sekaligus. Dioptimalkan untuk bahasa Inggris: dalam bahasa lain kualitasnya bisa berbeda. Biayanya lebih tinggi, sekitar US$ 0,11 per menit dengan layar, ditagih bahkan saat hening. Hanya dengan kunci Anda sendiri.',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'Percakapan suara dari OpenAI yang tetap mendengar saat berbicara. Hanya suara: layar tidak dikirim ke sana di sini. Hanya dengan kunci Anda sendiri.',
    'Only with your own key.': 'Hanya dengan kunci Anda sendiri.',
    'Add the key in Settings. This option works only with your own key.':
      'Tambahkan kunci di Pengaturan. Opsi ini hanya berfungsi dengan kunci Anda sendiri.',
    'Natural conversation (beta) has no key': 'Percakapan alami (beta) belum punya kunci',
    'Google refused the key for Natural conversation (beta)':
      'Google menolak kunci untuk Percakapan alami (beta)',
    'Natural conversation (beta) disconnected': 'Percakapan alami (beta) terputus',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 belum punya kunci',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI menolak kunci GPT-Live 1.2',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 terputus',
  },
}
