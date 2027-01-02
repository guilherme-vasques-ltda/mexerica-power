import type { Locale } from '../../i18n/languages.ts'

// Quick decisions: who receives the labels for each provider, and the OpenRouter model hint.
export const DECISION_PROVIDERS_PT_BR = {
  Recommended: 'Recomendado',
  'Only filtered screen labels go to Google. Never what you typed.':
    'Só os rótulos filtrados da tela vão para o Google. O que você digitou nunca é enviado.',
  'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
    'Só os rótulos filtrados da tela vão para a OpenAI. O que você digitou nunca é enviado. Por padrão, a OpenAI não treina com dados da API e os guarda por até 30 dias para checar abuso.',
  'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
    'Só os rótulos filtrados da tela vão para o OpenRouter, que os repassa a quem faz o modelo escolhido. O que você digitou nunca é enviado.',
  'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
    'Só os rótulos filtrados da tela vão para o Mexerica Cloud. O que você digitou nunca é enviado.',
  'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
    'Se a sua chave do Google for do nível gratuito, o Google pode usar esses rótulos para melhorar os produtos dele, e pessoas podem revisá-los.',
  'Only models made for decisions are listed.': 'Só aparecem os modelos feitos para decidir.',
} as const

export type DecisionProvidersKey = keyof typeof DECISION_PROVIDERS_PT_BR

export const DECISION_PROVIDERS_LOCALES: Record<
  Exclude<Locale, 'en'>,
  Record<DecisionProvidersKey, string>
> = {
  'pt-BR': DECISION_PROVIDERS_PT_BR,
  'pt-PT': {
    Recommended: 'Recomendado',
    'Only filtered screen labels go to Google. Never what you typed.':
      'Só os rótulos filtrados do ecrã vão para a Google. O que escreveu nunca é enviado.',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'Só os rótulos filtrados do ecrã vão para a OpenAI. O que escreveu nunca é enviado. Por predefinição, a OpenAI não treina com dados da API e guarda-os até 30 dias para verificar abusos.',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'Só os rótulos filtrados do ecrã vão para o OpenRouter, que os passa a quem faz o modelo escolhido. O que escreveu nunca é enviado.',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'Só os rótulos filtrados do ecrã vão para o Mexerica Cloud. O que escreveu nunca é enviado.',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'Se a sua chave da Google for do nível gratuito, a Google pode usar estes rótulos para melhorar os produtos dela, e pessoas podem revê-los.',
    'Only models made for decisions are listed.': 'Só aparecem os modelos feitos para decidir.',
  },
  es: {
    Recommended: 'Recomendado',
    'Only filtered screen labels go to Google. Never what you typed.':
      'Solo las etiquetas filtradas de la pantalla van a Google. Nunca lo que escribiste.',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'Solo las etiquetas filtradas de la pantalla van a OpenAI. Nunca lo que escribiste. De forma predeterminada, OpenAI no entrena con datos de la API y los guarda hasta 30 días para detectar abusos.',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'Solo las etiquetas filtradas de la pantalla van a OpenRouter, que las pasa a quien hace el modelo elegido. Nunca lo que escribiste.',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'Solo las etiquetas filtradas de la pantalla van a Mexerica Cloud. Nunca lo que escribiste.',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'Si tu clave de Google es del nivel gratuito, Google puede usar estas etiquetas para mejorar sus productos, y personas pueden revisarlas.',
    'Only models made for decisions are listed.': 'Solo aparecen los modelos hechos para decidir.',
  },
  'es-AR': {
    Recommended: 'Recomendado',
    'Only filtered screen labels go to Google. Never what you typed.':
      'Solo las etiquetas filtradas de la pantalla van a Google. Nunca lo que escribiste.',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'Solo las etiquetas filtradas de la pantalla van a OpenAI. Nunca lo que escribiste. De forma predeterminada, OpenAI no entrena con datos de la API y los guarda hasta 30 días para detectar abusos.',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'Solo las etiquetas filtradas de la pantalla van a OpenRouter, que las pasa a quien hace el modelo elegido. Nunca lo que escribiste.',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'Solo las etiquetas filtradas de la pantalla van a Mexerica Cloud. Nunca lo que escribiste.',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'Si tu clave de Google es del nivel gratuito, Google puede usar estas etiquetas para mejorar sus productos, y personas pueden revisarlas.',
    'Only models made for decisions are listed.': 'Solo aparecen los modelos hechos para decidir.',
  },
  fr: {
    Recommended: 'Recommandé',
    'Only filtered screen labels go to Google. Never what you typed.':
      "Seuls les libellés filtrés de l'écran vont à Google. Jamais ce que vous avez tapé.",
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      "Seuls les libellés filtrés de l'écran vont à OpenAI. Jamais ce que vous avez tapé. Par défaut, OpenAI n'entraîne pas ses modèles sur les données de l'API et les conserve jusqu'à 30 jours pour détecter les abus.",
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      "Seuls les libellés filtrés de l'écran vont à OpenRouter, qui les transmet à l'éditeur du modèle choisi. Jamais ce que vous avez tapé.",
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      "Seuls les libellés filtrés de l'écran vont à Mexerica Cloud. Jamais ce que vous avez tapé.",
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'Si votre clé Google est du niveau gratuit, Google peut utiliser ces libellés pour améliorer ses produits, et des personnes peuvent les relire.',
    'Only models made for decisions are listed.':
      'Seuls les modèles conçus pour décider sont proposés.',
  },
  it: {
    Recommended: 'Consigliato',
    'Only filtered screen labels go to Google. Never what you typed.':
      'Solo le etichette filtrate dello schermo vanno a Google. Mai quello che hai digitato.',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      "Solo le etichette filtrate dello schermo vanno a OpenAI. Mai quello che hai digitato. Per impostazione predefinita, OpenAI non addestra i modelli sui dati dell'API e li conserva fino a 30 giorni per controllare gli abusi.",
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'Solo le etichette filtrate dello schermo vanno a OpenRouter, che le passa a chi produce il modello scelto. Mai quello che hai digitato.',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'Solo le etichette filtrate dello schermo vanno a Mexerica Cloud. Mai quello che hai digitato.',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'Se la tua chiave Google è del livello gratuito, Google può usare queste etichette per migliorare i suoi prodotti, e delle persone possono rivederle.',
    'Only models made for decisions are listed.': 'Compaiono solo i modelli fatti per decidere.',
  },
  de: {
    Recommended: 'Empfohlen',
    'Only filtered screen labels go to Google. Never what you typed.':
      'Nur gefilterte Bildschirmbeschriftungen gehen an Google. Nie das, was du getippt hast.',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'Nur gefilterte Bildschirmbeschriftungen gehen an OpenAI. Nie das, was du getippt hast. Standardmäßig trainiert OpenAI nicht mit API-Daten und speichert sie bis zu 30 Tage, um Missbrauch zu prüfen.',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'Nur gefilterte Bildschirmbeschriftungen gehen an OpenRouter, das sie an den Anbieter des gewählten Modells weitergibt. Nie das, was du getippt hast.',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'Nur gefilterte Bildschirmbeschriftungen gehen an Mexerica Cloud. Nie das, was du getippt hast.',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'Wenn dein Google-Schlüssel aus dem kostenlosen Kontingent stammt, kann Google diese Beschriftungen zur Verbesserung seiner Produkte nutzen, und Menschen können sie prüfen.',
    'Only models made for decisions are listed.':
      'Es werden nur Modelle angezeigt, die zum Entscheiden gemacht sind.',
  },
  pl: {
    Recommended: 'Polecane',
    'Only filtered screen labels go to Google. Never what you typed.':
      'Do Google trafiają tylko przefiltrowane etykiety z ekranu. Nigdy to, co wpisano.',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'Do OpenAI trafiają tylko przefiltrowane etykiety z ekranu. Nigdy to, co wpisano. Domyślnie OpenAI nie trenuje na danych z API i przechowuje je do 30 dni, by wykrywać nadużycia.',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'Do OpenRouter trafiają tylko przefiltrowane etykiety z ekranu, a on przekazuje je twórcy wybranego modelu. Nigdy to, co wpisano.',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'Do Mexerica Cloud trafiają tylko przefiltrowane etykiety z ekranu. Nigdy to, co wpisano.',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'Jeśli Twój klucz Google pochodzi z darmowego poziomu, Google może używać tych etykiet do ulepszania swoich produktów, a ludzie mogą je przeglądać.',
    'Only models made for decisions are listed.':
      'Widoczne są tylko modele stworzone do podejmowania decyzji.',
  },
  uk: {
    Recommended: 'Рекомендовано',
    'Only filtered screen labels go to Google. Never what you typed.':
      'До Google надходять лише відфільтровані підписи з екрана. Ніколи не те, що ви ввели.',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'До OpenAI надходять лише відфільтровані підписи з екрана. Ніколи не те, що ви ввели. За замовчуванням OpenAI не навчає моделі на даних API і зберігає їх до 30 днів для перевірки зловживань.',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'До OpenRouter надходять лише відфільтровані підписи з екрана, і він передає їх розробнику вибраної моделі. Ніколи не те, що ви ввели.',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'До Mexerica Cloud надходять лише відфільтровані підписи з екрана. Ніколи не те, що ви ввели.',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'Якщо ваш ключ Google із безкоштовного рівня, Google може використовувати ці підписи для покращення своїх продуктів, а люди можуть їх переглядати.',
    'Only models made for decisions are listed.':
      'Показано лише моделі, створені для ухвалення рішень.',
  },
  ru: {
    Recommended: 'Рекомендуется',
    'Only filtered screen labels go to Google. Never what you typed.':
      'В Google уходят только отфильтрованные подписи с экрана. Никогда не то, что вы ввели.',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'В OpenAI уходят только отфильтрованные подписи с экрана. Никогда не то, что вы ввели. По умолчанию OpenAI не обучает модели на данных API и хранит их до 30 дней для проверки злоупотреблений.',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'В OpenRouter уходят только отфильтрованные подписи с экрана, и он передаёт их создателю выбранной модели. Никогда не то, что вы ввели.',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'В Mexerica Cloud уходят только отфильтрованные подписи с экрана. Никогда не то, что вы ввели.',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'Если ваш ключ Google из бесплатного уровня, Google может использовать эти подписи для улучшения своих продуктов, а люди могут их просматривать.',
    'Only models made for decisions are listed.':
      'Показаны только модели, созданные для принятия решений.',
  },
  id: {
    Recommended: 'Disarankan',
    'Only filtered screen labels go to Google. Never what you typed.':
      'Hanya label layar yang sudah disaring yang dikirim ke Google. Tidak pernah yang Anda ketik.',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'Hanya label layar yang sudah disaring yang dikirim ke OpenAI. Tidak pernah yang Anda ketik. Secara default, OpenAI tidak melatih model dengan data API dan menyimpannya hingga 30 hari untuk memeriksa penyalahgunaan.',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'Hanya label layar yang sudah disaring yang dikirim ke OpenRouter, yang meneruskannya ke pembuat model yang dipilih. Tidak pernah yang Anda ketik.',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'Hanya label layar yang sudah disaring yang dikirim ke Mexerica Cloud. Tidak pernah yang Anda ketik.',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'Jika kunci Google Anda dari tingkat gratis, Google dapat memakai label ini untuk meningkatkan produknya, dan orang dapat meninjaunya.',
    'Only models made for decisions are listed.':
      'Hanya model yang dibuat untuk mengambil keputusan yang ditampilkan.',
  },
  ja: {
    Recommended: 'おすすめ',
    'Only filtered screen labels go to Google. Never what you typed.':
      'Google に送られるのは、フィルター済みの画面のラベルだけです。入力した内容は送られません。',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'OpenAI に送られるのは、フィルター済みの画面のラベルだけです。入力した内容は送られません。初期設定では、OpenAI は API のデータを学習に使わず、不正利用の確認のため最大 30 日間保管します。',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'OpenRouter に送られるのは、フィルター済みの画面のラベルだけです。OpenRouter は選んだモデルの提供元に渡します。入力した内容は送られません。',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'Mexerica Cloud に送られるのは、フィルター済みの画面のラベルだけです。入力した内容は送られません。',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'Google のキーが無料枠のものだと、Google はこれらのラベルを製品の改善に使うことがあり、人が確認することもあります。',
    'Only models made for decisions are listed.': '判定用に作られたモデルだけを表示しています。',
  },
  ko: {
    Recommended: '추천',
    'Only filtered screen labels go to Google. Never what you typed.':
      'Google에는 필터링된 화면 라벨만 전송됩니다. 입력한 내용은 절대 전송되지 않습니다.',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'OpenAI에는 필터링된 화면 라벨만 전송됩니다. 입력한 내용은 절대 전송되지 않습니다. 기본적으로 OpenAI는 API 데이터로 학습하지 않으며, 악용 확인을 위해 최대 30일 동안 보관합니다.',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'OpenRouter에는 필터링된 화면 라벨만 전송되며, OpenRouter는 이를 선택한 모델의 제공사에 전달합니다. 입력한 내용은 절대 전송되지 않습니다.',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'Mexerica Cloud에는 필터링된 화면 라벨만 전송됩니다. 입력한 내용은 절대 전송되지 않습니다.',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'Google 키가 무료 등급이면 Google이 이 라벨을 제품 개선에 사용할 수 있고, 사람이 검토할 수도 있습니다.',
    'Only models made for decisions are listed.': '판단용으로 만들어진 모델만 표시됩니다.',
  },
  th: {
    Recommended: 'แนะนำ',
    'Only filtered screen labels go to Google. Never what you typed.':
      'ส่งไปยัง Google เฉพาะป้ายกำกับบนหน้าจอที่กรองแล้วเท่านั้น ไม่ส่งสิ่งที่คุณพิมพ์',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'ส่งไปยัง OpenAI เฉพาะป้ายกำกับบนหน้าจอที่กรองแล้วเท่านั้น ไม่ส่งสิ่งที่คุณพิมพ์ โดยค่าเริ่มต้น OpenAI ไม่นำข้อมูล API ไปฝึกโมเดล และเก็บไว้ไม่เกิน 30 วันเพื่อตรวจการใช้งานในทางที่ผิด',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'ส่งไปยัง OpenRouter เฉพาะป้ายกำกับบนหน้าจอที่กรองแล้วเท่านั้น และ OpenRouter จะส่งต่อให้ผู้สร้างโมเดลที่เลือก ไม่ส่งสิ่งที่คุณพิมพ์',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'ส่งไปยัง Mexerica Cloud เฉพาะป้ายกำกับบนหน้าจอที่กรองแล้วเท่านั้น ไม่ส่งสิ่งที่คุณพิมพ์',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'หากคีย์ Google ของคุณเป็นระดับฟรี Google อาจใช้ป้ายกำกับเหล่านี้เพื่อปรับปรุงผลิตภัณฑ์ และอาจมีคนตรวจดู',
    'Only models made for decisions are listed.': 'แสดงเฉพาะโมเดลที่สร้างมาเพื่อการตัดสินใจ',
  },
  'zh-CN': {
    Recommended: '推荐',
    'Only filtered screen labels go to Google. Never what you typed.':
      '只有过滤后的屏幕标签会发送给 Google。你输入的内容绝不会发送。',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      '只有过滤后的屏幕标签会发送给 OpenAI。你输入的内容绝不会发送。默认情况下，OpenAI 不使用 API 数据训练模型，并会保留最多 30 天用于滥用检查。',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      '只有过滤后的屏幕标签会发送给 OpenRouter，再由它转给所选模型的提供方。你输入的内容绝不会发送。',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      '只有过滤后的屏幕标签会发送给 Mexerica Cloud。你输入的内容绝不会发送。',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      '如果你的 Google 密钥属于免费层级，Google 可能会用这些标签改进其产品，并可能由人员审阅。',
    'Only models made for decisions are listed.': '只列出专为决策打造的模型。',
  },
  'zh-TW': {
    Recommended: '推薦',
    'Only filtered screen labels go to Google. Never what you typed.':
      '只有過濾後的螢幕標籤會傳送給 Google。你輸入的內容絕不會傳送。',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      '只有過濾後的螢幕標籤會傳送給 OpenAI。你輸入的內容絕不會傳送。預設情況下，OpenAI 不會使用 API 資料訓練模型，並會保留最多 30 天以檢查濫用。',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      '只有過濾後的螢幕標籤會傳送給 OpenRouter，再由它轉給所選模型的提供者。你輸入的內容絕不會傳送。',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      '只有過濾後的螢幕標籤會傳送給 Mexerica Cloud。你輸入的內容絕不會傳送。',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      '如果你的 Google 金鑰屬於免費方案，Google 可能會使用這些標籤來改進其產品，並可能由人員審閱。',
    'Only models made for decisions are listed.': '只列出專為決策打造的模型。',
  },
  hi: {
    Recommended: 'सुझाया गया',
    'Only filtered screen labels go to Google. Never what you typed.':
      'Google को सिर्फ़ स्क्रीन के फ़िल्टर किए गए लेबल जाते हैं। आपने जो टाइप किया, वह कभी नहीं।',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'OpenAI को सिर्फ़ स्क्रीन के फ़िल्टर किए गए लेबल जाते हैं। आपने जो टाइप किया, वह कभी नहीं। डिफ़ॉल्ट रूप से OpenAI API डेटा पर ट्रेनिंग नहीं करता और दुरुपयोग की जाँच के लिए उसे 30 दिन तक रखता है।',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'OpenRouter को सिर्फ़ स्क्रीन के फ़िल्टर किए गए लेबल जाते हैं, और वह उन्हें चुने गए मॉडल के निर्माता को भेजता है। आपने जो टाइप किया, वह कभी नहीं।',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'Mexerica Cloud को सिर्फ़ स्क्रीन के फ़िल्टर किए गए लेबल जाते हैं। आपने जो टाइप किया, वह कभी नहीं।',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'अगर आपकी Google कुंजी मुफ़्त टियर की है, तो Google इन लेबल का उपयोग अपने उत्पाद बेहतर करने के लिए कर सकता है, और लोग इन्हें देख सकते हैं।',
    'Only models made for decisions are listed.': 'सिर्फ़ फ़ैसले के लिए बने मॉडल दिखाए गए हैं।',
  },
  bn: {
    Recommended: 'সুপারিশকৃত',
    'Only filtered screen labels go to Google. Never what you typed.':
      'Google-এ শুধু স্ক্রিনের ফিল্টার করা লেবেল যায়। আপনি যা টাইপ করেছেন, তা কখনো নয়।',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'OpenAI-তে শুধু স্ক্রিনের ফিল্টার করা লেবেল যায়। আপনি যা টাইপ করেছেন, তা কখনো নয়। ডিফল্টভাবে OpenAI API-এর ডেটা দিয়ে প্রশিক্ষণ দেয় না এবং অপব্যবহার যাচাইয়ের জন্য তা ৩০ দিন পর্যন্ত রাখে।',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'OpenRouter-এ শুধু স্ক্রিনের ফিল্টার করা লেবেল যায়, আর সেটি বেছে নেওয়া মডেলের নির্মাতার কাছে পাঠায়। আপনি যা টাইপ করেছেন, তা কখনো নয়।',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'Mexerica Cloud-এ শুধু স্ক্রিনের ফিল্টার করা লেবেল যায়। আপনি যা টাইপ করেছেন, তা কখনো নয়।',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'আপনার Google কী যদি ফ্রি স্তরের হয়, Google এই লেবেলগুলো তার পণ্য উন্নত করতে ব্যবহার করতে পারে, এবং মানুষ সেগুলো পর্যালোচনা করতে পারে।',
    'Only models made for decisions are listed.':
      'শুধু সিদ্ধান্ত নেওয়ার জন্য তৈরি মডেল দেখানো হয়।',
  },
  ur: {
    Recommended: 'تجویز کردہ',
    'Only filtered screen labels go to Google. Never what you typed.':
      'Google کو صرف اسکرین کے فلٹر کیے گئے لیبل جاتے ہیں۔ آپ نے جو ٹائپ کیا، وہ کبھی نہیں۔',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'OpenAI کو صرف اسکرین کے فلٹر کیے گئے لیبل جاتے ہیں۔ آپ نے جو ٹائپ کیا، وہ کبھی نہیں۔ پہلے سے طے شدہ طور پر OpenAI API کے ڈیٹا پر تربیت نہیں کرتا اور غلط استعمال کی جانچ کے لیے اسے 30 دن تک رکھتا ہے۔',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'OpenRouter کو صرف اسکرین کے فلٹر کیے گئے لیبل جاتے ہیں، اور وہ انہیں منتخب ماڈل بنانے والے کو بھیجتا ہے۔ آپ نے جو ٹائپ کیا، وہ کبھی نہیں۔',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'Mexerica Cloud کو صرف اسکرین کے فلٹر کیے گئے لیبل جاتے ہیں۔ آپ نے جو ٹائپ کیا، وہ کبھی نہیں۔',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'اگر آپ کی Google کلید مفت درجے کی ہے تو Google ان لیبلز کو اپنی مصنوعات بہتر بنانے کے لیے استعمال کر سکتا ہے، اور لوگ انہیں دیکھ سکتے ہیں۔',
    'Only models made for decisions are listed.': 'صرف فیصلے کے لیے بنائے گئے ماڈل دکھائے گئے ہیں۔',
  },
  gn: {
    Recommended: 'Oñemomba’eguasúva',
    'Only filtered screen labels go to Google. Never what you typed.':
      'Google-pe oho pantalla réra oñemopotĩva añoite. Ndohói araka’eve ne rehai va’ekue.',
    'Only filtered screen labels go to OpenAI. Never what you typed. By default, OpenAI does not train on API data and keeps it for up to 30 days to check for abuse.':
      'OpenAI-pe oho pantalla réra oñemopotĩva añoite. Ndohói araka’eve ne rehai va’ekue. Ijypýpe, OpenAI ndohekombo’éi API marandu reheve ha oñongatu 30 ára peve ohecha hag̃ua ojepuru vaíramo.',
    'Only filtered screen labels go to OpenRouter, which passes them to the maker of the chosen model. Never what you typed.':
      'OpenRouter-pe oho pantalla réra oñemopotĩva añoite, ha ha’e ombohasa ojapóvape modelo ojeiporavova’ekue. Ndohói araka’eve ne rehai va’ekue.',
    'Only filtered screen labels go to Mexerica Cloud. Never what you typed.':
      'Mexerica Cloud-pe oho pantalla réra oñemopotĩva añoite. Ndohói araka’eve ne rehai va’ekue.',
    'If your Google key is from the free tier, Google may use these labels to improve its products, and people may review them.':
      'Ne Google clave hína nivel gratuito-gua ramo, Google ikatu oipuru ko’ã réra omoporãve hag̃ua imba’ekuéra, ha tapichakuéra ikatu ohecha.',
    'Only models made for decisions are listed.':
      'Ojehechauka modelo ojejapova’ekue odesidi hag̃ua añoite.',
  },
}
