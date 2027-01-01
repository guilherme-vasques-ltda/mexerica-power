/* eslint-disable max-lines */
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
      'Agrega la clave en Configuración. Esta opción funciona solo con tu propia clave.',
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
      'Ajoutez la clé dans Paramètres. Cette option fonctionne uniquement avec votre propre clé.',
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
  'es-AR': {
    'Natural conversation (beta)': 'Conversación natural (beta)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex escucha, ve y habla al mismo tiempo. Está optimizado para inglés: en otros idiomas la calidad puede variar. Cuesta más, unos US$ 0,11 por minuto con la pantalla, cobrado incluso en silencio. Solo con tu propia clave.',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'Conversación por voz de OpenAI que escucha mientras habla. Solo voz: la pantalla no se le envía acá. Solo con tu propia clave.',
    'Only with your own key.': 'Solo con tu propia clave.',
    'Add the key in Settings. This option works only with your own key.':
      'Agregá la clave en Configuración. Esta opción funciona solo con tu propia clave.',
    'Natural conversation (beta) has no key': 'Conversación natural (beta) no tiene clave',
    'Google refused the key for Natural conversation (beta)':
      'Google rechazó la clave de Conversación natural (beta)',
    'Natural conversation (beta) disconnected': 'Conversación natural (beta) se desconectó',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 no tiene clave',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI rechazó la clave de GPT-Live 1.2',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 se desconectó',
  },
  'pt-PT': {
    'Natural conversation (beta)': 'Conversa natural (beta)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'O Gemini Live Duplex ouve, vê e fala ao mesmo tempo. Está otimizado para inglês: noutros idiomas a qualidade pode variar. Custa mais, cerca de US$ 0,11 por minuto com o ecrã, faturado mesmo em silêncio. Apenas com a sua própria chave.',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'Conversa por voz da OpenAI que ouve enquanto fala. Só voz: o ecrã não vai para lá aqui. Apenas com a sua própria chave.',
    'Only with your own key.': 'Apenas com a sua própria chave.',
    'Add the key in Settings. This option works only with your own key.':
      'Adicione a chave em Definições. Esta opção funciona apenas com a sua própria chave.',
    'Natural conversation (beta) has no key': 'A Conversa natural (beta) não tem chave',
    'Google refused the key for Natural conversation (beta)':
      'O Google recusou a chave da Conversa natural (beta)',
    'Natural conversation (beta) disconnected': 'A Conversa natural (beta) desligou-se',
    'GPT-Live 1.2 has no key': 'O GPT-Live 1.2 não tem chave',
    'OpenAI refused the GPT-Live 1.2 key': 'A OpenAI recusou a chave do GPT-Live 1.2',
    'GPT-Live 1.2 disconnected': 'O GPT-Live 1.2 desligou-se',
  },
  hi: {
    'Natural conversation (beta)': 'स्वाभाविक बातचीत (बीटा)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex एक साथ सुनता, देखता और बोलता है। अंग्रेज़ी के लिए बना है: अन्य भाषाओं में गुणवत्ता अलग हो सकती है। लागत ज़्यादा है, स्क्रीन के साथ लगभग US$ 0.11 प्रति मिनट, चुप रहने पर भी बिल लगता है। केवल अपनी कुंजी के साथ।',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'OpenAI की आवाज़ वाली बातचीत जो बोलते समय भी सुनती है। केवल आवाज़: यहाँ स्क्रीन नहीं भेजी जाती। केवल अपनी कुंजी के साथ।',
    'Only with your own key.': 'केवल अपनी कुंजी के साथ।',
    'Add the key in Settings. This option works only with your own key.':
      'सेटिंग्स में कुंजी जोड़ें। यह विकल्प केवल आपकी कुंजी के साथ चलता है।',
    'Natural conversation (beta) has no key': 'स्वाभाविक बातचीत (बीटा) के पास कुंजी नहीं है',
    'Google refused the key for Natural conversation (beta)':
      'Google ने स्वाभाविक बातचीत (बीटा) की कुंजी मना कर दी',
    'Natural conversation (beta) disconnected': 'स्वाभाविक बातचीत (बीटा) कट गई',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 के पास कुंजी नहीं है',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI ने GPT-Live 1.2 की कुंजी मना कर दी',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 कट गया',
  },
  it: {
    'Natural conversation (beta)': 'Conversazione naturale (beta)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex ascolta, vede e parla allo stesso tempo. Ottimizzato per l’inglese: in altre lingue la qualità può variare. Costa di più, circa US$ 0,11 al minuto con lo schermo, addebitato anche in silenzio. Solo con la tua chiave.',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'Conversazione vocale di OpenAI che ascolta mentre parla. Solo voce: lo schermo non viene inviato qui. Solo con la tua chiave.',
    'Only with your own key.': 'Solo con la tua chiave.',
    'Add the key in Settings. This option works only with your own key.':
      'Aggiungi la chiave in Impostazioni. Questa opzione funziona solo con la tua chiave.',
    'Natural conversation (beta) has no key': 'Conversazione naturale (beta) non ha una chiave',
    'Google refused the key for Natural conversation (beta)':
      'Google ha rifiutato la chiave per Conversazione naturale (beta)',
    'Natural conversation (beta) disconnected': 'Conversazione naturale (beta) disconnessa',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 non ha una chiave',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI ha rifiutato la chiave di GPT-Live 1.2',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 disconnesso',
  },
  bn: {
    'Natural conversation (beta)': 'স্বাভাবিক কথোপকথন (বিটা)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex একসাথে শোনে, দেখে ও কথা বলে। ইংরেজির জন্য তৈরি: অন্য ভাষায় মান ভিন্ন হতে পারে। খরচ বেশি, স্ক্রিনসহ প্রতি মিনিটে প্রায় US$ 0.11, চুপ থাকলেও চার্জ হয়। শুধু আপনার নিজের কী দিয়ে।',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'OpenAI-এর ভয়েস কথোপকথন যা কথা বলার সময়ও শোনে। শুধু কণ্ঠ: এখানে স্ক্রিন পাঠানো হয় না। শুধু আপনার নিজের কী দিয়ে।',
    'Only with your own key.': 'শুধু আপনার নিজের কী দিয়ে।',
    'Add the key in Settings. This option works only with your own key.':
      'সেটিংসে কী যোগ করুন। এই বিকল্পটি শুধু আপনার নিজের কী দিয়ে কাজ করে।',
    'Natural conversation (beta) has no key': 'স্বাভাবিক কথোপকথন (বিটা)-এর কী নেই',
    'Google refused the key for Natural conversation (beta)':
      'Google স্বাভাবিক কথোপকথন (বিটা)-এর কী প্রত্যাখ্যান করেছে',
    'Natural conversation (beta) disconnected': 'স্বাভাবিক কথোপকথন (বিটা) বিচ্ছিন্ন হয়েছে',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2-এর কী নেই',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI GPT-Live 1.2 কী প্রত্যাখ্যান করেছে',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 বিচ্ছিন্ন হয়েছে',
  },
  ru: {
    'Natural conversation (beta)': 'Естественный разговор (бета)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex слушает, видит и говорит одновременно. Оптимизирован для английского: в других языках качество может отличаться. Стоит дороже, около US$ 0,11 в минуту с экраном, оплачивается даже в тишине. Только со своим ключом.',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'Голосовой разговор OpenAI, который слушает, пока говорит. Только голос: экран сюда не отправляется. Только со своим ключом.',
    'Only with your own key.': 'Только со своим ключом.',
    'Add the key in Settings. This option works only with your own key.':
      'Добавьте ключ в Настройках. Эта опция работает только со своим ключом.',
    'Natural conversation (beta) has no key': 'Для «Естественного разговора (бета)» нет ключа',
    'Google refused the key for Natural conversation (beta)':
      'Google отклонил ключ для «Естественного разговора (бета)»',
    'Natural conversation (beta) disconnected': '«Естественный разговор (бета)» отключён',
    'GPT-Live 1.2 has no key': 'Для GPT-Live 1.2 нет ключа',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI отклонил ключ GPT-Live 1.2',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 отключён',
  },
  ur: {
    'Natural conversation (beta)': 'قدرتی گفتگو (بیٹا)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex ایک ساتھ سنتا، دیکھتا اور بولتا ہے۔ انگریزی کے لیے بہتر بنایا گیا ہے: دوسری زبانوں میں معیار بدل سکتا ہے۔ لاگت زیادہ ہے، اسکرین کے ساتھ تقریباً US$ 0.11 فی منٹ، خاموشی میں بھی چارج ہوتا ہے۔ صرف اپنی کلید کے ساتھ۔',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'OpenAI کی صوتی گفتگو جو بولتے ہوئے بھی سنتی ہے۔ صرف آواز: اسکرین یہاں نہیں بھیجی جاتی۔ صرف اپنی کلید کے ساتھ۔',
    'Only with your own key.': 'صرف اپنی کلید کے ساتھ۔',
    'Add the key in Settings. This option works only with your own key.':
      'ترتیبات میں کلید شامل کریں۔ یہ اختیار صرف آپ کی اپنی کلید سے کام کرتا ہے۔',
    'Natural conversation (beta) has no key': 'قدرتی گفتگو (بیٹا) کی کلید نہیں ہے',
    'Google refused the key for Natural conversation (beta)':
      'Google نے قدرتی گفتگو (بیٹا) کی کلید مسترد کر دی',
    'Natural conversation (beta) disconnected': 'قدرتی گفتگو (بیٹا) منقطع ہو گئی',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 کی کلید نہیں ہے',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI نے GPT-Live 1.2 کی کلید مسترد کر دی',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 منقطع ہو گیا',
  },
  gn: {
    'Natural conversation (beta)': 'Ñemongeta hekópe (beta)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex ohendu, ohecha ha oñe’ẽ oñondive. Ojejapo porãve inglés-pe. Hepyve, US$ 0,11 rupi minuto-pe. Ne llave ndive añoite.',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'OpenAI ñemongeta ñe’ẽme ohendúva oñe’ẽ aja. Ñe’ẽ añoite: pantálla ndohói. Ne llave ndive añoite.',
    'Only with your own key.': 'Ne llave ndive añoite.',
    'Add the key in Settings. This option works only with your own key.':
      'Emoĩ llave Ñemohendápe. Ko opción omba’apo ne llave ndive añoite.',
    'Natural conversation (beta) has no key': 'Ñemongeta hekópe (beta) ndorekói llave',
    'Google refused the key for Natural conversation (beta)':
      'Google ombotove llave Ñemongeta hekópe (beta)-gui',
    'Natural conversation (beta) disconnected': 'Ñemongeta hekópe (beta) osẽ',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 ndorekói llave',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI ombotove GPT-Live 1.2 llave',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 osẽ',
  },
  de: {
    'Natural conversation (beta)': 'Natürliches Gespräch (Beta)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex hört, sieht und spricht gleichzeitig. Für Englisch optimiert: In anderen Sprachen kann die Qualität variieren. Kostet mehr, ca. US$ 0,11 pro Minute mit Bildschirm, auch bei Stille abgerechnet. Nur mit eigenem Schlüssel.',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'Sprachgespräch von OpenAI, das beim Sprechen zuhört. Nur Sprache: Der Bildschirm wird hier nicht gesendet. Nur mit eigenem Schlüssel.',
    'Only with your own key.': 'Nur mit eigenem Schlüssel.',
    'Add the key in Settings. This option works only with your own key.':
      'Füge den Schlüssel in den Einstellungen hinzu. Diese Option funktioniert nur mit eigenem Schlüssel.',
    'Natural conversation (beta) has no key': 'Natürliches Gespräch (Beta) hat keinen Schlüssel',
    'Google refused the key for Natural conversation (beta)':
      'Google hat den Schlüssel für Natürliches Gespräch (Beta) abgelehnt',
    'Natural conversation (beta) disconnected': 'Natürliches Gespräch (Beta) getrennt',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 hat keinen Schlüssel',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI hat den Schlüssel für GPT-Live 1.2 abgelehnt',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 getrennt',
  },
  pl: {
    'Natural conversation (beta)': 'Naturalna rozmowa (beta)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex słucha, widzi i mówi jednocześnie. Zoptymalizowany pod angielski: w innych językach jakość może się różnić. Kosztuje więcej, ok. US$ 0,11 za minutę z ekranem, rozliczany nawet w ciszy. Tylko z własnym kluczem.',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'Rozmowa głosowa OpenAI, która słucha podczas mówienia. Tylko głos: ekran nie jest tu wysyłany. Tylko z własnym kluczem.',
    'Only with your own key.': 'Tylko z własnym kluczem.',
    'Add the key in Settings. This option works only with your own key.':
      'Dodaj klucz w Ustawieniach. Ta opcja działa tylko z własnym kluczem.',
    'Natural conversation (beta) has no key': 'Naturalna rozmowa (beta) nie ma klucza',
    'Google refused the key for Natural conversation (beta)':
      'Google odrzucił klucz dla Naturalnej rozmowy (beta)',
    'Natural conversation (beta) disconnected': 'Naturalna rozmowa (beta) rozłączona',
    'GPT-Live 1.2 has no key': 'GPT-Live 1.2 nie ma klucza',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI odrzucił klucz GPT-Live 1.2',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 rozłączony',
  },
  uk: {
    'Natural conversation (beta)': 'Природна розмова (бета)',
    'GPT-Live 1.2': 'GPT-Live 1.2',
    'Gemini Live Duplex listens, sees and speaks at the same time. Optimized for English: in other languages quality may vary. Costs more, about US$ 0.11 per minute with the screen, billed even in silence. Only with your own key.':
      'Gemini Live Duplex слухає, бачить і говорить одночасно. Оптимізовано для англійської: в інших мовах якість може відрізнятися. Коштує дорожче, близько US$ 0,11 за хвилину з екраном, оплачується навіть у тиші. Лише з власним ключем.',
    'Voice conversation by OpenAI that listens while it speaks. Voice only: the screen does not go to it here. Only with your own key.':
      'Голосова розмова OpenAI, яка слухає під час мовлення. Лише голос: екран сюди не надсилається. Лише з власним ключем.',
    'Only with your own key.': 'Лише з власним ключем.',
    'Add the key in Settings. This option works only with your own key.':
      'Додайте ключ у Налаштуваннях. Цей параметр працює лише з власним ключем.',
    'Natural conversation (beta) has no key': 'Для «Природної розмови (бета)» немає ключа',
    'Google refused the key for Natural conversation (beta)':
      'Google відхилив ключ для «Природної розмови (бета)»',
    'Natural conversation (beta) disconnected': '«Природну розмову (бета)» від’єднано',
    'GPT-Live 1.2 has no key': 'Для GPT-Live 1.2 немає ключа',
    'OpenAI refused the GPT-Live 1.2 key': 'OpenAI відхилив ключ GPT-Live 1.2',
    'GPT-Live 1.2 disconnected': 'GPT-Live 1.2 від’єднано',
  },
}
