import type { Locale } from '../../i18n/languages.ts'

// The warning about a free Google key before Live goes to Google with the person's own key.
export const LIVE_FREE_KEY_PT_BR = {
  'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
    'Se a sua chave do Google é do nível gratuito, o Google pode usar o que vai ao vivo (a sua voz e a sua tela) para melhorar os produtos dele, e pessoas podem revisar esse conteúdo.',
  'Use a key from a Google project with billing turned on to keep it out of training.':
    'Use uma chave de um projeto do Google com faturamento ativo para que isso não entre em treinamento.',
  'I understand. My key is paid, or I accept this.':
    'Entendi. A minha chave é paga, ou eu aceito isso.',
} as const

export type LiveFreeKeyKey = keyof typeof LIVE_FREE_KEY_PT_BR

export const LIVE_FREE_KEY_LOCALES: Record<
  Exclude<Locale, 'en'>,
  Record<LiveFreeKeyKey, string>
> = {
  'pt-BR': LIVE_FREE_KEY_PT_BR,
  es: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'Si tu clave de Google es del nivel gratuito, Google puede usar lo que va en vivo (tu voz y tu pantalla) para mejorar sus productos, y personas pueden revisarlo.',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'Usa una clave de un proyecto de Google con facturación activa para que no se use en entrenamiento.',
    'I understand. My key is paid, or I accept this.':
      'Entendido. Mi clave es de pago, o lo acepto.',
  },
  fr: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'Si votre clé Google est du niveau gratuit, Google peut utiliser ce qui passe en direct (votre voix et votre écran) pour améliorer ses produits, et des personnes peuvent le relire.',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      "Utilisez une clé d'un projet Google avec la facturation activée pour qu'il ne serve pas à l'entraînement.",
    'I understand. My key is paid, or I accept this.':
      "J'ai compris. Ma clé est payante, ou je l'accepte.",
  },
  'zh-TW': {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      '如果你的 Google 金鑰屬於免費方案，Google 可能會使用即時傳送的內容（你的聲音和螢幕）來改進其產品，並可能由人員審閱。',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      '請使用已啟用計費的 Google 專案金鑰，避免內容被用於訓練。',
    'I understand. My key is paid, or I accept this.': '我了解。我的金鑰是付費的，或我接受這一點。',
  },
  'zh-CN': {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      '如果你的 Google 密钥属于免费层级，Google 可能会使用实时发送的内容（你的声音和屏幕）来改进其产品，并可能由人员审阅。',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      '请使用已开启结算的 Google 项目密钥，避免内容被用于训练。',
    'I understand. My key is paid, or I accept this.': '我明白。我的密钥是付费的，或我接受这一点。',
  },
  ja: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'Google のキーが無料枠のものなら、ライブで送る内容（声と画面）が Google の製品改善に使われ、人が確認することがあります。',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'トレーニングに使われないよう、課金を有効にした Google プロジェクトのキーを使ってください。',
    'I understand. My key is paid, or I accept this.':
      '理解しました。キーは有料です、または了承します。',
  },
  ko: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'Google 키가 무료 등급이면 Google이 실시간으로 보내는 내용(음성과 화면)을 제품 개선에 사용할 수 있고, 사람이 검토할 수도 있습니다.',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      '학습에 쓰이지 않도록 결제가 켜진 Google 프로젝트의 키를 사용하세요.',
    'I understand. My key is paid, or I accept this.':
      '이해했습니다. 제 키는 유료이거나, 이에 동의합니다.',
  },
  th: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'หากคีย์ Google ของคุณเป็นระดับฟรี Google อาจใช้สิ่งที่ส่งแบบสด (เสียงและหน้าจอของคุณ) เพื่อปรับปรุงผลิตภัณฑ์ และอาจมีคนตรวจสอบ',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'ใช้คีย์จากโปรเจกต์ Google ที่เปิดการเรียกเก็บเงินแล้ว เพื่อไม่ให้ถูกนำไปฝึก',
    'I understand. My key is paid, or I accept this.':
      'เข้าใจแล้ว คีย์ของฉันเป็นแบบชำระเงิน หรือฉันยอมรับเรื่องนี้',
  },
  id: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'Jika kunci Google Anda dari tingkat gratis, Google dapat memakai apa yang dikirim langsung (suara dan layar Anda) untuk meningkatkan produknya, dan orang dapat meninjaunya.',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'Gunakan kunci dari proyek Google dengan penagihan aktif agar tidak dipakai untuk pelatihan.',
    'I understand. My key is paid, or I accept this.':
      'Saya mengerti. Kunci saya berbayar, atau saya menerimanya.',
  },
  'es-AR': {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'Si tu clave de Google es del nivel gratuito, Google puede usar lo que va en vivo (tu voz y tu pantalla) para mejorar sus productos, y personas pueden revisarlo.',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'Usá una clave de un proyecto de Google con facturación activa para que no se use en entrenamiento.',
    'I understand. My key is paid, or I accept this.':
      'Entendido. Mi clave es paga, o lo acepto.',
  },
  'pt-PT': {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'Se a sua chave do Google for do nível gratuito, o Google pode usar o que vai em direto (a sua voz e o seu ecrã) para melhorar os produtos, e pessoas podem rever esse conteúdo.',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'Use uma chave de um projeto do Google com faturação ativa para que não entre em treino.',
    'I understand. My key is paid, or I accept this.':
      'Compreendi. A minha chave é paga, ou aceito isto.',
  },
  hi: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'यदि आपकी Google कुंजी मुफ़्त स्तर की है, तो Google लाइव भेजी जाने वाली सामग्री (आपकी आवाज़ और स्क्रीन) का उपयोग अपने उत्पाद बेहतर बनाने में कर सकता है, और लोग इसकी समीक्षा कर सकते हैं।',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'इसे प्रशिक्षण से बाहर रखने के लिए बिलिंग चालू वाले Google प्रोजेक्ट की कुंजी इस्तेमाल करें।',
    'I understand. My key is paid, or I accept this.':
      'मैं समझ गया। मेरी कुंजी सशुल्क है, या मैं इसे स्वीकार करता हूँ।',
  },
  it: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'Se la tua chiave Google è del livello gratuito, Google può usare ciò che va in diretta (la tua voce e il tuo schermo) per migliorare i suoi prodotti, e delle persone possono esaminarlo.',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'Usa una chiave di un progetto Google con fatturazione attiva per escluderlo dall’addestramento.',
    'I understand. My key is paid, or I accept this.':
      'Ho capito. La mia chiave è a pagamento, oppure accetto.',
  },
  bn: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'আপনার Google কী যদি ফ্রি টিয়ারের হয়, তাহলে Google লাইভ পাঠানো বিষয়বস্তু (আপনার কণ্ঠ ও স্ক্রিন) পণ্য উন্নয়নে ব্যবহার করতে পারে এবং মানুষ তা পর্যালোচনা করতে পারে।',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'প্রশিক্ষণ থেকে বাইরে রাখতে বিলিং চালু থাকা Google প্রজেক্টের কী ব্যবহার করুন।',
    'I understand. My key is paid, or I accept this.':
      'বুঝেছি। আমার কী পেইড, অথবা আমি এটি মেনে নিচ্ছি।',
  },
  ru: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'Если ваш ключ Google относится к бесплатному тарифу, Google может использовать передаваемые данные (голос и экран) для улучшения продуктов, а люди могут их просматривать.',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'Используйте ключ из проекта Google с включённой оплатой, чтобы данные не использовались для обучения.',
    'I understand. My key is paid, or I accept this.':
      'Понятно. У меня платный ключ, либо я принимаю это.',
  },
  ur: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'اگر آپ کی Google کلید مفت درجے کی ہے، تو Google لائیو جانے والا مواد (آپ کی آواز اور اسکرین) اپنی مصنوعات بہتر بنانے کے لیے استعمال کر سکتا ہے اور لوگ اس کا جائزہ لے سکتے ہیں۔',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'اسے تربیت سے باہر رکھنے کے لیے بلنگ فعال Google پروجیکٹ کی کلید استعمال کریں۔',
    'I understand. My key is paid, or I accept this.':
      'میں سمجھ گیا۔ میری کلید ادا شدہ ہے، یا میں یہ قبول کرتا ہوں۔',
  },
  gn: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'Ne Google llave hepy’ỹva ramo, Google ikatu oipuru ne ñe’ẽ ha pantálla omoporãve haguã hembiapo.',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'Eipuru llave peteĩ Google proyecto oñepagáva gui.',
    'I understand. My key is paid, or I accept this.':
      'Aikuaa. Che llave oñepaga, térã amoneĩ kóva.',
  },
  de: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'Wenn dein Google-Schlüssel aus dem kostenlosen Tarif stammt, darf Google die Live-Inhalte (Stimme und Bildschirm) zur Produktverbesserung nutzen, und Menschen können sie prüfen.',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'Nutze einen Schlüssel aus einem Google-Projekt mit aktiver Abrechnung, damit nichts ins Training fließt.',
    'I understand. My key is paid, or I accept this.':
      'Verstanden. Mein Schlüssel ist bezahlt, oder ich akzeptiere das.',
  },
  pl: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'Jeśli twój klucz Google pochodzi z darmowego planu, Google może wykorzystywać przesyłane treści (głos i ekran) do ulepszania produktów, a ludzie mogą je przeglądać.',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'Użyj klucza z projektu Google z włączonym rozliczaniem, aby wykluczyć je z trenowania.',
    'I understand. My key is paid, or I accept this.':
      'Rozumiem. Mój klucz jest płatny lub akceptuję to.',
  },
  uk: {
    'If your Google key is from the free tier, Google may use what goes live (your voice and your screen) to improve its products, and people may review it.':
      'Якщо ваш ключ Google з безкоштовного тарифу, Google може використовувати передані дані (голос і екран) для покращення продуктів, а люди можуть їх переглядати.',
    'Use a key from a Google project with billing turned on to keep it out of training.':
      'Використовуйте ключ із проєкту Google з увімкненою оплатою, щоб дані не йшли на навчання.',
    'I understand. My key is paid, or I accept this.':
      'Зрозуміло. У мене платний ключ або я погоджуюся з цим.',
  },
}
