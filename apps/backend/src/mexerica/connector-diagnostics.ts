import { PLUGINS_BRAND_NAME, pluginsBrandText } from './brand'
import { normalizeLanguage } from './error-copy'
import { CUT_ANSWER } from './mcp-cut-copy'

import type { SupportedLanguage } from './error-copy'

const categories = [
  'auth_expired',
  'forbidden',
  'rate_limited',
  'unreachable',
  'misconfigured',
  'policy_refusal',
  'outcome_unknown',
] as const

type Category = (typeof categories)[number]
type Copy = Record<
  SupportedLanguage,
  readonly [string, string, string, string, string, string, string]
>

const messages: Copy = {
  en: [
    'This app needs authorization.',
    'This app refused access.',
    'This app received too many requests. Try the connection later.',
    'Could not reach this app.',
    'Check the configuration for this app.',
    'The current permissions do not allow this action.',
    'The action may have run. Check the result before trying again.',
  ],
  'pt-BR': [
    'Este app precisa de autorização.',
    'Este app recusou a solicitação de acesso.',
    'Este app recebeu solicitações demais. Verifique a conexão mais tarde.',
    'Não foi possível acessar este app.',
    'Confira a configuração deste app.',
    'As permissões atuais não permitem esta ação.',
    'A ação pode ter sido executada. Confira o resultado antes de tentar novamente.',
  ],
  'pt-PT': [
    'Esta app precisa de autorização.',
    'Esta app recusou o acesso.',
    'Esta app recebeu demasiados pedidos. Tente ligar-se mais tarde.',
    'Não foi possível aceder a esta app.',
    'Verifique a configuração desta app.',
    'As permissões atuais não permitem esta ação.',
    'A ação pode já ter sido executada. Verifique o resultado antes de tentar novamente.',
  ],
  es: [
    'Esta app necesita autorización.',
    'Esta app denegó el acceso.',
    'Esta app recibió demasiadas solicitudes. Comprueba la conexión más tarde.',
    'No se pudo acceder a esta app.',
    'Comprueba la configuración de esta app.',
    'Los permisos actuales no permiten esta acción.',
    'Es posible que la acción se haya ejecutado. Comprueba el resultado antes de repetirla.',
  ],
  'es-AR': [
    'Esta app necesita autorización.',
    'Esta app rechazó el acceso.',
    'Esta app recibió demasiadas solicitudes. Probá conectarte más tarde.',
    'No se pudo acceder a esta app.',
    'Revisá la configuración de esta app.',
    'Los permisos actuales no permiten esta acción.',
    'Puede que la acción ya se haya ejecutado. Revisá el resultado antes de volver a intentarlo.',
  ],
  fr: [
    'Cette application nécessite une autorisation.',
    'Cette application a refusé l’accès.',
    'Cette application a reçu trop de requêtes. Réessayez la connexion plus tard.',
    'Impossible de joindre cette application.',
    'Vérifiez la configuration de cette application.',
    'Les autorisations actuelles ne permettent pas cette action.',
    'L’action a peut-être été exécutée. Vérifiez le résultat avant de réessayer.',
  ],
  it: [
    'Questa app richiede autorizzazione.',
    'Questa app ha negato l’accesso.',
    'Questa app ha ricevuto troppe richieste. Riprova a connetterti più tardi.',
    'Impossibile raggiungere questa app.',
    'Controlla la configurazione di questa app.',
    'I permessi attuali non consentono questa azione.',
    'L’azione potrebbe essere già stata eseguita. Controlla il risultato prima di riprovare.',
  ],
  de: [
    'Diese App benötigt eine Autorisierung.',
    'Diese App hat den Zugriff verweigert.',
    'Diese App hat zu viele Anfragen erhalten. Versuch die Verbindung später noch einmal.',
    'Diese App konnte nicht erreicht werden.',
    'Prüf die Einstellungen dieser App.',
    'Die aktuellen Berechtigungen erlauben diese Aktion nicht.',
    'Die Aktion wurde vielleicht schon ausgeführt. Prüf das Ergebnis, bevor du es erneut versuchst.',
  ],
  pl: [
    'Ta aplikacja wymaga autoryzacji.',
    'Ta aplikacja odmówiła dostępu.',
    'Ta aplikacja otrzymała zbyt wiele żądań. Spróbuj połączyć się później.',
    'Nie udało się połączyć z tą aplikacją.',
    'Sprawdź konfigurację tej aplikacji.',
    'Obecne uprawnienia nie pozwalają na tę czynność.',
    'Ta czynność mogła się już wykonać. Sprawdź wynik, zanim spróbujesz ponownie.',
  ],
  ru: [
    'Этому приложению нужна авторизация.',
    'Это приложение отклонило доступ.',
    'Это приложение получило слишком много запросов. Попробуй подключиться позже.',
    'Не удалось связаться с этим приложением.',
    'Проверь настройки этого приложения.',
    'Текущие права не позволяют выполнить это действие.',
    'Действие могло уже выполниться. Проверь результат, прежде чем повторять.',
  ],
  uk: [
    'Цьому застосунку потрібна авторизація.',
    'Цей застосунок відхилив доступ.',
    'Цей застосунок отримав забагато запитів. Спробуй підключитися пізніше.',
    'Не вдалося зв’язатися з цим застосунком.',
    'Перевір налаштування цього застосунку.',
    'Поточні права не дозволяють виконати цю дію.',
    'Дія могла вже виконатися. Перевір результат, перш ніж повторювати.',
  ],
  hi: [
    'इस ऐप को अनुमति की ज़रूरत है।',
    'इस ऐप ने एक्सेस से मना कर दिया।',
    'इस ऐप को बहुत ज़्यादा अनुरोध मिले हैं। थोड़ी देर बाद फिर कोशिश करें।',
    'इस ऐप से कनेक्ट नहीं हो सका।',
    'इस ऐप की सेटिंग्स जांचें।',
    'मौजूदा अनुमतियाँ इस काम की इजाज़त नहीं देतीं।',
    'यह काम शायद पहले ही हो चुका है। दोबारा कोशिश करने से पहले नतीजा देख लें।',
  ],
  bn: [
    'এই অ্যাপটির অনুমোদন দরকার।',
    'এই অ্যাপটি অ্যাক্সেস প্রত্যাখ্যান করেছে।',
    'এই অ্যাপে অনেক বেশি অনুরোধ এসেছে। পরে আবার সংযোগের চেষ্টা করুন।',
    'এই অ্যাপে পৌঁছানো যায়নি।',
    'এই অ্যাপের সেটিংস পরীক্ষা করুন।',
    'বর্তমান অনুমতিগুলো দিয়ে এই কাজটি করা যাবে না।',
    'কাজটি হয়তো হয়ে গেছে। আবার চেষ্টা করার আগে ফলাফল দেখে নিন।',
  ],
  ur: [
    'اس ایپ کو اجازت درکار ہے۔',
    'اس ایپ نے رسائی سے انکار کر دیا۔',
    'اس ایپ کو بہت زیادہ درخواستیں ملی ہیں۔ بعد میں دوبارہ کنیکٹ کریں۔',
    'اس ایپ تک رسائی نہیں ہو سکی۔',
    'اس ایپ کی سیٹنگز چیک کریں۔',
    'موجودہ اجازتیں اس عمل کی اجازت نہیں دیتیں۔',
    'ممکن ہے یہ عمل ہو چکا ہو۔ دوبارہ کوشش سے پہلے نتیجہ دیکھ لیں۔',
  ],
  gn: [
    'Ko app oikotevẽ ñemoneĩ.',
    'Ko app ndohejaichéi jeike.',
    'Ko app ohupyty hetaiterei jerure. Eha’ã jey eñembojoaju upéi.',
    'Ndaikatúi oñeguahẽ ko app-pe.',
    'Ehechajey ko app ñembosako’i.',
    'Umi ñemoneĩ ko’ág̃agua ndohejaichéi ko tembiapo.',
    'Ko tembiapo ikatu ojejapo ra’e. Ehechajey osẽva eha’ã jey mboyve.',
  ],
  id: [
    'Aplikasi ini memerlukan otorisasi.',
    'Aplikasi ini menolak akses.',
    'Aplikasi ini menerima terlalu banyak permintaan. Coba koneksi nanti.',
    'Tidak dapat menjangkau aplikasi ini.',
    'Periksa konfigurasi aplikasi ini.',
    'Izin saat ini tidak mengizinkan tindakan ini.',
    'Tindakan mungkin sudah berjalan. Periksa hasilnya sebelum mencoba lagi.',
  ],
  ja: [
    'このアプリには認証が必要です。',
    'このアプリはアクセスを拒否しました。',
    'このアプリへのリクエストが多すぎます。後でもう一度接続を確認してください。',
    'このアプリに接続できませんでした。',
    'このアプリの設定を確認してください。',
    '現在の権限ではこの操作は許可されていません。',
    '操作が実行された可能性があります。再試行する前に結果を確認してください。',
  ],
  ko: [
    '이 앱에는 인증이 필요합니다.',
    '이 앱에서 액세스를 거부했습니다.',
    '이 앱에 요청이 너무 많습니다. 나중에 연결을 확인하세요.',
    '이 앱에 연결할 수 없습니다.',
    '이 앱의 설정을 확인하세요.',
    '현재 권한으로는 이 작업을 할 수 없습니다.',
    '작업이 실행되었을 수 있습니다. 다시 시도하기 전에 결과를 확인하세요.',
  ],
  th: [
    'แอปนี้ต้องได้รับการอนุญาต',
    'แอปนี้ปฏิเสธการเข้าถึง',
    'แอปนี้ได้รับคำขอมากเกินไป โปรดตรวจสอบการเชื่อมต่ออีกครั้งในภายหลัง',
    'ไม่สามารถเชื่อมต่อแอปนี้ได้',
    'ตรวจสอบการตั้งค่าของแอปนี้',
    'สิทธิ์ปัจจุบันไม่อนุญาตให้ทำรายการนี้',
    'รายการอาจดำเนินการไปแล้ว ตรวจสอบผลก่อนลองอีกครั้ง',
  ],
  'zh-Hans': [
    '此应用需要授权。',
    '此应用拒绝了访问。',
    '此应用收到的请求过多，请稍后检查连接。',
    '无法连接到此应用。',
    '请检查此应用的配置。',
    '当前权限不允许执行此操作。',
    '操作可能已经执行。重试前请检查结果。',
  ],
  'zh-Hant': [
    '此應用程式需要授權。',
    '此應用程式拒絕了存取。',
    '此應用程式收到的請求過多，請稍後檢查連線。',
    '無法連線至此應用程式。',
    '請檢查此應用程式的設定。',
    '目前的權限不允許執行此操作。',
    '操作可能已經執行。重試前請檢查結果。',
  ],
}

export type ConnectorFailureDiagnostic = {
  version: 1
  provider: 'mcp' | 'mexerica_plugins'
  appName: string
  connectionId?: string
  shared?: true
  httpStatus?: number
  category: Category
  /** The app's answer was cut before its end. */
  incomplete?: true
  userMessage: string
  retryable: boolean
  reconnectable: boolean
  probeAt: string
}

function categoryFor(httpStatus?: number): Category {
  if (httpStatus === 401) return 'auth_expired'
  if (httpStatus === 403) return 'forbidden'
  if (httpStatus === 429) return 'rate_limited'
  if (!httpStatus || httpStatus === 408 || httpStatus >= 500) return 'unreachable'

  return 'misconfigured'
}

export function connectorAppName(provider: ConnectorFailureDiagnostic['provider'], value: string) {
  const name = pluginsBrandText(value)

  return /^[\p{L}\p{N} ._+&()-]{1,100}$/u.test(name) && name.trim()
    ? name
    : provider === 'mcp'
      ? 'MCP'
      : PLUGINS_BRAND_NAME
}

export function connectorDiagnostic(input: {
  provider: ConnectorFailureDiagnostic['provider']
  appName: string
  connectionId?: string
  shared?: true
  httpStatus?: number
  locale?: string | null
  category?: Category
  mayProbe?: boolean
  mayReconnect?: boolean
  incomplete?: boolean
}): ConnectorFailureDiagnostic {
  const category = input.category ?? categoryFor(input.httpStatus)
  const index = categories.indexOf(category)
  const language = normalizeLanguage(input.locale) ?? 'en'

  return {
    version: 1,
    provider: input.provider,
    appName: connectorAppName(input.provider, input.appName),
    ...(input.connectionId && !input.shared ? { connectionId: input.connectionId } : {}),
    ...(input.shared ? { shared: true } : {}),
    ...(input.httpStatus ? { httpStatus: input.httpStatus } : {}),
    category,
    ...(input.incomplete ? { incomplete: true } : {}),
    userMessage: input.incomplete ? CUT_ANSWER[language] : messages[language][index]!,
    retryable: Boolean(
      input.mayProbe &&
      !input.incomplete &&
      (category === 'rate_limited' ||
        category === 'unreachable' ||
        category === 'outcome_unknown' ||
        (input.provider === 'mexerica_plugins' && category === 'auth_expired')),
    ),
    reconnectable: Boolean(input.mayReconnect && category === 'auth_expired'),
    probeAt: new Date().toISOString(),
  }
}
