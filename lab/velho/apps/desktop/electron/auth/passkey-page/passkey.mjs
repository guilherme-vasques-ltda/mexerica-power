// The page the desktop app opens in the system browser to run a passkey
// ceremony (electron/auth/passkey-ceremony.ts is the other half of the
// contract). It reads the request from the URL fragment, which the browser
// never sends to a server, asks the browser for the passkey, and hands the
// answer to the app's loopback listener. It stores nothing.

const REDIRECT = /^http:\/\/127\.0\.0\.1:(\d{1,5})\/callback$/
const STATE = /^[A-Za-z0-9_-]{16,64}$/

const COPY = {
  en: [
    'Passkey',
    'Continue',
    'Confirm with your passkey to finish in the Mexerica app.',
    'All set. You can close this tab and return to Mexerica.',
    'The passkey was not saved. Go back to the Mexerica app and try again.',
    'This link is not valid. Open it again from the Mexerica app.',
    'This browser cannot create passkeys. Update it or try another browser.',
  ],
  'pt-BR': [
    'Chave de acesso',
    'Continuar',
    'Confirme com a sua chave de acesso para concluir no app Mexerica.',
    'Pronto. Você já pode fechar esta aba e voltar ao Mexerica.',
    'A chave de acesso não foi salva. Volte ao app Mexerica e tente de novo.',
    'Este link não é válido. Abra-o de novo pelo app Mexerica.',
    'Este navegador não cria chaves de acesso. Atualize-o ou use outro navegador.',
  ],
  es: [
    'Llave de acceso',
    'Continuar',
    'Confirma con tu llave de acceso para terminar en la app Mexerica.',
    'Listo. Puedes cerrar esta pestaña y volver a Mexerica.',
    'No se guardó la llave de acceso. Vuelve a la app Mexerica e inténtalo de nuevo.',
    'Este enlace no es válido. Ábrelo de nuevo desde la app Mexerica.',
    'Este navegador no puede crear llaves de acceso. Actualízalo o usa otro.',
  ],
  fr: [
    'Clé d’accès',
    'Continuer',
    'Confirmez avec votre clé d’accès pour terminer dans l’app Mexerica.',
    'C’est fait. Vous pouvez fermer cet onglet et revenir à Mexerica.',
    'La clé d’accès n’a pas été enregistrée. Retournez dans l’app Mexerica et réessayez.',
    'Ce lien n’est pas valide. Rouvrez-le depuis l’app Mexerica.',
    'Ce navigateur ne peut pas créer de clés d’accès. Mettez-le à jour ou changez de navigateur.',
  ],
  id: [
    'Passkey',
    'Lanjutkan',
    'Konfirmasi dengan passkey Anda untuk menyelesaikan di aplikasi Mexerica.',
    'Selesai. Anda bisa menutup tab ini dan kembali ke Mexerica.',
    'Passkey tidak tersimpan. Kembali ke aplikasi Mexerica dan coba lagi.',
    'Tautan ini tidak valid. Buka lagi dari aplikasi Mexerica.',
    'Browser ini tidak dapat membuat passkey. Perbarui atau gunakan browser lain.',
  ],
  ja: [
    'パスキー',
    '続ける',
    'Mexericaアプリで完了するには、パスキーで確認してください。',
    '完了しました。このタブを閉じてMexericaに戻れます。',
    'パスキーは保存されませんでした。Mexericaアプリに戻ってもう一度お試しください。',
    'このリンクは無効です。Mexericaアプリからもう一度開いてください。',
    'このブラウザではパスキーを作成できません。更新するか別のブラウザをお使いください。',
  ],
  ko: [
    '패스키',
    '계속',
    'Mexerica 앱에서 마치려면 패스키로 확인하세요.',
    '완료되었습니다. 이 탭을 닫고 Mexerica로 돌아가세요.',
    '패스키가 저장되지 않았습니다. Mexerica 앱으로 돌아가 다시 시도하세요.',
    '이 링크는 유효하지 않습니다. Mexerica 앱에서 다시 여세요.',
    '이 브라우저에서는 패스키를 만들 수 없습니다. 업데이트하거나 다른 브라우저를 사용하세요.',
  ],
  th: [
    'พาสคีย์',
    'ดำเนินการต่อ',
    'ยืนยันด้วยพาสคีย์เพื่อทำให้เสร็จในแอป Mexerica',
    'เรียบร้อย ปิดแท็บนี้แล้วกลับไปที่ Mexerica ได้เลย',
    'ไม่ได้บันทึกพาสคีย์ กลับไปที่แอป Mexerica แล้วลองอีกครั้ง',
    'ลิงก์นี้ไม่ถูกต้อง เปิดอีกครั้งจากแอป Mexerica',
    'เบราว์เซอร์นี้สร้างพาสคีย์ไม่ได้ อัปเดตหรือใช้เบราว์เซอร์อื่น',
  ],
  'zh-Hans': [
    '通行密钥',
    '继续',
    '请用通行密钥确认，以在 Mexerica 应用中完成。',
    '完成。您可以关闭此标签页并返回 Mexerica。',
    '通行密钥未保存。请返回 Mexerica 应用重试。',
    '此链接无效。请从 Mexerica 应用重新打开。',
    '此浏览器无法创建通行密钥。请更新或更换浏览器。',
  ],
  'zh-Hant': [
    '密碼金鑰',
    '繼續',
    '請用密碼金鑰確認，以在 Mexerica 應用程式中完成。',
    '完成。您可以關閉此分頁並返回 Mexerica。',
    '密碼金鑰未儲存。請返回 Mexerica 應用程式重試。',
    '此連結無效。請從 Mexerica 應用程式重新開啟。',
    '此瀏覽器無法建立密碼金鑰。請更新或更換瀏覽器。',
  ],
  'pt-PT': [
    'Chave de acesso',
    'Continuar',
    'Confirme com a sua chave de acesso para concluir na app Mexerica.',
    'Pronto. Já pode fechar este separador e voltar ao Mexerica.',
    'A chave de acesso não foi guardada. Volte à app Mexerica e tente novamente.',
    'Esta ligação não é válida. Abra-a novamente a partir da app Mexerica.',
    'Este navegador não cria chaves de acesso. Atualize-o ou use outro navegador.',
  ],
  'es-AR': [
    'Llave de acceso',
    'Continuar',
    'Confirmá con tu llave de acceso para terminar en la app Mexerica.',
    'Listo. Podés cerrar esta pestaña y volver a Mexerica.',
    'No se guardó la llave de acceso. Volvé a la app Mexerica y probá de nuevo.',
    'Este enlace no es válido. Abrilo de nuevo desde la app Mexerica.',
    'Este navegador no puede crear llaves de acceso. Actualizalo o usá otro.',
  ],
  hi: [
    'पासकी',
    'जारी रखें',
    'Mexerica ऐप में पूरा करने के लिए अपनी पासकी से पुष्टि करें।',
    'हो गया। अब आप यह टैब बंद करके Mexerica पर लौट सकते हैं।',
    'पासकी सेव नहीं हुई। Mexerica ऐप पर लौटें और फिर से कोशिश करें।',
    'यह लिंक मान्य नहीं है। इसे Mexerica ऐप से फिर से खोलें।',
    'यह ब्राउज़र पासकी नहीं बना सकता। इसे अपडेट करें या कोई दूसरा ब्राउज़र इस्तेमाल करें।',
  ],
  it: [
    'Passkey',
    'Continua',
    'Conferma con la tua passkey per completare nell’app Mexerica.',
    'Fatto. Puoi chiudere questa scheda e tornare a Mexerica.',
    'La passkey non è stata salvata. Torna all’app Mexerica e riprova.',
    'Questo link non è valido. Riaprilo dall’app Mexerica.',
    'Questo browser non può creare passkey. Aggiornalo o usa un altro browser.',
  ],
  bn: [
    'পাসকি',
    'চালিয়ে যান',
    'Mexerica অ্যাপে শেষ করতে আপনার পাসকি দিয়ে নিশ্চিত করুন।',
    'হয়ে গেছে। এখন এই ট্যাব বন্ধ করে Mexerica-তে ফিরে যেতে পারেন।',
    'পাসকি সংরক্ষণ হয়নি। Mexerica অ্যাপে ফিরে আবার চেষ্টা করুন।',
    'এই লিংকটি বৈধ নয়। Mexerica অ্যাপ থেকে আবার খুলুন।',
    'এই ব্রাউজার পাসকি তৈরি করতে পারে না। এটি আপডেট করুন বা অন্য ব্রাউজার ব্যবহার করুন।',
  ],
  ru: [
    'Ключ доступа',
    'Продолжить',
    'Подтвердите ключом доступа, чтобы завершить в приложении Mexerica.',
    'Готово. Можно закрыть эту вкладку и вернуться в Mexerica.',
    'Ключ доступа не сохранён. Вернитесь в приложение Mexerica и попробуйте снова.',
    'Эта ссылка недействительна. Откройте её снова из приложения Mexerica.',
    'Этот браузер не умеет создавать ключи доступа. Обновите его или используйте другой.',
  ],
  ur: [
    'پاس کی',
    'جاری رکھیں',
    'Mexerica ایپ میں مکمل کرنے کے لیے اپنی پاس کی سے تصدیق کریں۔',
    'ہو گیا۔ اب آپ یہ ٹیب بند کر کے Mexerica پر واپس جا سکتے ہیں۔',
    'پاس کی محفوظ نہیں ہوئی۔ Mexerica ایپ پر واپس جائیں اور دوبارہ کوشش کریں۔',
    'یہ لنک درست نہیں ہے۔ اسے Mexerica ایپ سے دوبارہ کھولیں۔',
    'یہ براؤزر پاس کی نہیں بنا سکتا۔ اسے اپ ڈیٹ کریں یا کوئی دوسرا براؤزر استعمال کریں۔',
  ],
  gn: [
    'Clave jeikeha',
    'Segui',
    'Emoañete ne clave jeikeha rupive emohu’ã hag̃ua app Mexerica-pe.',
    'Oĩma. Ikatu emboty ko pestaña ha ejevy Mexerica-pe.',
    'Clave jeikeha noñeñongatúi. Ejevy app Mexerica-pe ha eñeha’ã jey.',
    'Ko enlace ndoikói. Eipe’a jey app Mexerica guive.',
    'Ko navegador ndaikatúi ojapo clave jeikeha. Embopyahu térã eipuru ambue navegador.',
  ],
  de: [
    'Passkey',
    'Weiter',
    'Bestätige mit deinem Passkey, um in der Mexerica-App abzuschließen.',
    'Fertig. Du kannst diesen Tab schließen und zu Mexerica zurückkehren.',
    'Der Passkey wurde nicht gespeichert. Geh zurück zur Mexerica-App und versuche es erneut.',
    'Dieser Link ist ungültig. Öffne ihn erneut aus der Mexerica-App.',
    'Dieser Browser kann keine Passkeys erstellen. Aktualisiere ihn oder nutze einen anderen Browser.',
  ],
  pl: [
    'Klucz dostępu',
    'Dalej',
    'Potwierdź kluczem dostępu, aby dokończyć w aplikacji Mexerica.',
    'Gotowe. Możesz zamknąć tę kartę i wrócić do Mexerica.',
    'Klucz dostępu nie został zapisany. Wróć do aplikacji Mexerica i spróbuj ponownie.',
    'Ten link jest nieprawidłowy. Otwórz go ponownie z aplikacji Mexerica.',
    'Ta przeglądarka nie może tworzyć kluczy dostępu. Zaktualizuj ją lub użyj innej.',
  ],
  uk: [
    'Ключ доступу',
    'Продовжити',
    'Підтвердьте ключем доступу, щоб завершити в застосунку Mexerica.',
    'Готово. Можна закрити цю вкладку й повернутися до Mexerica.',
    'Ключ доступу не збережено. Поверніться до застосунку Mexerica і спробуйте ще раз.',
    'Це посилання недійсне. Відкрийте його знову із застосунку Mexerica.',
    'Цей браузер не може створювати ключі доступу. Оновіть його або скористайтеся іншим.',
  ],
}

export function pickLanguage(tag) {
  const value = String(tag || '').toLowerCase()

  if (/^zh-(hant|tw|hk|mo)/.test(value)) return 'zh-Hant'
  if (value.startsWith('zh')) return 'zh-Hans'
  if (value === 'pt-pt' || value.startsWith('pt-pt-')) return 'pt-PT'
  if (value.startsWith('pt')) return 'pt-BR'
  if (value === 'es-ar' || value.startsWith('es-ar-')) return 'es-AR'
  const primary = value.split(/[-_]/)[0]

  if (primary === 'in') return 'id'

  return primary in COPY ? primary : 'en'
}

export function copyFor(tag) {
  const [title, go, ask, done, failed, invalid, unsupported] = COPY[pickLanguage(tag)]

  return { title, go, ask, done, failed, invalid, unsupported }
}

export const LANGUAGES = Object.keys(COPY)

function fromBase64Url(value) {
  const padded = value
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(value.length / 4) * 4, '=')
  const bin = atob(padded)

  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

function toBase64Url(buffer) {
  const bytes = new Uint8Array(buffer)
  let bin = ''

  for (const b of bytes) bin += String.fromCharCode(b)

  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * The request in the URL fragment, or null when anything is off. The return
 * address must be the app's own loopback listener (127.0.0.1, an unprivileged
 * port, /callback): this page never sends an answer anywhere else.
 */
export function parseRequest(hash) {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''))
  const mode = params.get('mode')
  const redirect = params.get('redirect') || ''
  const state = params.get('state') || ''
  const match = REDIRECT.exec(redirect)

  if (mode !== 'get' && mode !== 'create') return null
  if (!match || Number(match[1]) < 1024 || Number(match[1]) > 65535) return null
  if (!STATE.test(state)) return null
  try {
    const options = JSON.parse(new TextDecoder().decode(fromBase64Url(params.get('options') || '')))

    if (!options || typeof options !== 'object' || typeof options.challenge !== 'string')
      return null

    return { mode, options, redirect, state }
  } catch {
    return null
  }
}

/** The server's JSON options as the browser's `navigator.credentials` wants them. */
export function toBrowserOptions(mode, json) {
  const withIds = (list) => (list || []).map((c) => ({ ...c, id: fromBase64Url(c.id) }))

  if (mode === 'create') {
    return {
      ...json,
      challenge: fromBase64Url(json.challenge),
      user: { ...json.user, id: fromBase64Url(json.user.id) },
      excludeCredentials: withIds(json.excludeCredentials),
    }
  }

  return {
    ...json,
    challenge: fromBase64Url(json.challenge),
    allowCredentials: withIds(json.allowCredentials),
  }
}

/** What the server verifies: the credential as plain JSON, binary fields in base64url. */
export function credentialToJson(credential) {
  if (typeof credential.toJSON === 'function') return credential.toJSON()
  const { response } = credential
  const out = {
    id: credential.id,
    rawId: toBase64Url(credential.rawId),
    type: credential.type,
    clientExtensionResults: credential.getClientExtensionResults?.() ?? {},
    authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
    response: { clientDataJSON: toBase64Url(response.clientDataJSON) },
  }

  if (response.attestationObject) {
    out.response.attestationObject = toBase64Url(response.attestationObject)
    out.response.transports = response.getTransports?.() ?? []
  } else {
    out.response.authenticatorData = toBase64Url(response.authenticatorData)
    out.response.signature = toBase64Url(response.signature)
    if (response.userHandle) out.response.userHandle = toBase64Url(response.userHandle)
  }

  return out
}

/** The address to send the browser back to: the answer, or only the state when there is none. */
export function returnUrl(request, credentialJson) {
  const url = new URL(request.redirect)

  url.searchParams.set('state', request.state)
  if (credentialJson) {
    url.searchParams.set(
      'credential',
      toBase64Url(new TextEncoder().encode(JSON.stringify(credentialJson))),
    )
  }

  return url.toString()
}

async function run(request, nav) {
  const options = toBrowserOptions(request.mode, request.options)
  const credential =
    request.mode === 'create'
      ? await nav.credentials.create({ publicKey: options })
      : await nav.credentials.get({ publicKey: options })

  if (!credential) throw new Error('no credential')

  return credentialToJson(credential)
}

export function start(doc, win) {
  const copy = copyFor(win.navigator.language)
  const title = doc.getElementById('title')
  const text = doc.getElementById('text')
  const go = doc.getElementById('go')
  const request = win.top === win ? parseRequest(win.location.hash) : null

  doc.documentElement.lang = pickLanguage(win.navigator.language)
  doc.documentElement.dir = doc.documentElement.lang === 'ur' ? 'rtl' : 'ltr'
  title.textContent = copy.title
  win.history.replaceState(null, '', win.location.pathname)
  if (!request) {
    text.textContent = copy.invalid

    return
  }
  if (!win.PublicKeyCredential || !win.navigator.credentials) {
    text.textContent = copy.unsupported

    return
  }
  text.textContent = copy.ask
  go.textContent = copy.go
  go.hidden = false
  go.addEventListener('click', async () => {
    go.disabled = true
    try {
      const answer = await run(request, win.navigator)

      text.textContent = copy.done
      go.hidden = true
      win.location.assign(returnUrl(request, answer))
    } catch {
      text.textContent = copy.failed
      go.hidden = true
      win.location.assign(returnUrl(request, null))
    }
  })
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') start(document, window)
