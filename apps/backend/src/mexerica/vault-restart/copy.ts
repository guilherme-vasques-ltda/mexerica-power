// What starting the Vault again says, in every language the apps ship (MEP-539): the mail to the
// account and the page the browser shows after a provider confirms who it is. A first Vault set up
// with a confirmation (an account with nothing before) never speaks of items that do not come back.
import { languageFromAcceptLanguage, normalizeLanguage } from '@/mexerica/error-copy'

import type { SupportedLanguage } from '@/mexerica/error-copy'

type Copy = {
  restartedSubject: string
  restarted: string
  firstSubject: string
  first: string
  notYou: string
  confirmedTitle: string
  confirmed: string
}

/** `{brand}`, `{when}` and `{device}` are filled in by `restartMail`. */
const COPY: Record<SupportedLanguage, Copy> = {
  en: {
    restartedSubject: 'Your {brand} Vault was started again',
    restarted:
      'Your {brand} Vault was started again on {when}, from the device "{device}". It is a new, empty Vault: the items from before stay sealed and do not come back, and your other devices are no longer in it.',
    firstSubject: 'Your {brand} Vault was set up',
    first:
      'Your {brand} Vault was set up on {when}, on the device "{device}", after you confirmed who you are.',
    notYou:
      "Not you? Change your password now, then go to Settings → Account → Signed-in devices and end the sessions you don't recognise.",
    confirmedTitle: 'Identity confirmed',
    confirmed: 'Go back to the app to finish. You can close this window.',
  },
  'pt-BR': {
    restartedSubject: 'Seu Cofre do {brand} foi recomeçado',
    restarted:
      'Seu Cofre do {brand} foi recomeçado em {when}, pelo aparelho "{device}". É um Cofre novo e vazio: os itens de antes continuam selados e não voltam, e seus outros aparelhos não fazem mais parte dele.',
    firstSubject: 'Seu Cofre do {brand} foi criado',
    first:
      'Seu Cofre do {brand} foi criado em {when}, no aparelho "{device}", depois que você confirmou sua identidade.',
    notYou:
      'Não foi você? Troque sua senha agora e, em Configurações → Conta → Aparelhos conectados, encerre as sessões que não reconhece.',
    confirmedTitle: 'Identidade confirmada',
    confirmed: 'Volte ao app para terminar. Você pode fechar esta janela.',
  },
  es: {
    restartedSubject: 'Tu Bóveda de {brand} se reinició',
    restarted:
      'Tu Bóveda de {brand} se reinició el {when}, desde el dispositivo "{device}". Es una Bóveda nueva y vacía: los elementos de antes siguen sellados y no vuelven, y tus otros dispositivos ya no forman parte de ella.',
    firstSubject: 'Se configuró tu Bóveda de {brand}',
    first:
      'Tu Bóveda de {brand} se configuró el {when}, en el dispositivo "{device}", después de confirmar tu identidad.',
    notYou:
      '¿No fuiste tú? Cambia tu contraseña ahora y, en Ajustes → Cuenta → Dispositivos con sesión, cierra las sesiones que no reconozcas.',
    confirmedTitle: 'Identidad confirmada',
    confirmed: 'Vuelve a la app para terminar. Puedes cerrar esta ventana.',
  },
  fr: {
    restartedSubject: 'Votre Coffre {brand} a été recommencé',
    restarted:
      'Votre Coffre {brand} a été recommencé le {when}, depuis l’appareil « {device} ». C’est un Coffre neuf et vide : les éléments d’avant restent scellés et ne reviennent pas, et vos autres appareils n’en font plus partie.',
    firstSubject: 'Votre Coffre {brand} a été créé',
    first:
      'Votre Coffre {brand} a été créé le {when}, sur l’appareil « {device} », après la confirmation de votre identité.',
    notYou:
      'Ce n’était pas vous ? Changez votre mot de passe maintenant, puis dans Réglages → Compte → Appareils connectés, fermez les sessions que vous ne reconnaissez pas.',
    confirmedTitle: 'Identité confirmée',
    confirmed: 'Revenez à l’app pour terminer. Vous pouvez fermer cette fenêtre.',
  },
  id: {
    restartedSubject: 'Brankas {brand} Anda dimulai ulang',
    restarted:
      'Brankas {brand} Anda dimulai ulang pada {when}, dari perangkat "{device}". Ini Brankas baru yang kosong: item sebelumnya tetap tersegel dan tidak kembali, dan perangkat Anda yang lain tidak lagi ada di dalamnya.',
    firstSubject: 'Brankas {brand} Anda telah disiapkan',
    first:
      'Brankas {brand} Anda disiapkan pada {when}, di perangkat "{device}", setelah Anda mengonfirmasi identitas Anda.',
    notYou:
      'Bukan Anda? Ganti kata sandi sekarang, lalu di Pengaturan → Akun → Perangkat yang masuk, akhiri sesi yang tidak Anda kenali.',
    confirmedTitle: 'Identitas dikonfirmasi',
    confirmed: 'Kembali ke aplikasi untuk menyelesaikan. Anda dapat menutup jendela ini.',
  },
  ja: {
    restartedSubject: '{brand} の保管庫がやり直されました',
    restarted:
      '{when} に、デバイス「{device}」から {brand} の保管庫がやり直されました。新しい空の保管庫です。以前の項目は封印されたままで戻らず、ほかのデバイスはもう含まれていません。',
    firstSubject: '{brand} の保管庫が設定されました',
    first: '本人確認のあと、{when} にデバイス「{device}」で {brand} の保管庫が設定されました。',
    notYou:
      '心当たりがない場合は、今すぐパスワードを変更し、設定 → アカウント → サインイン中のデバイス で見覚えのないセッションを終了してください。',
    confirmedTitle: '本人確認が完了しました',
    confirmed: 'アプリに戻って完了してください。このウィンドウは閉じてかまいません。',
  },
  ko: {
    restartedSubject: '{brand} 보관함을 다시 시작했습니다',
    restarted:
      '{when}에 기기 "{device}"에서 {brand} 보관함을 다시 시작했습니다. 새로운 빈 보관함입니다. 이전 항목은 봉인된 채로 남아 돌아오지 않으며, 다른 기기는 더 이상 포함되지 않습니다.',
    firstSubject: '{brand} 보관함이 설정되었습니다',
    first: '본인 확인 후 {when}에 기기 "{device}"에서 {brand} 보관함이 설정되었습니다.',
    notYou:
      '본인이 아닌가요? 지금 비밀번호를 변경한 뒤 설정 → 계정 → 로그인된 기기에서 알 수 없는 세션을 종료하세요.',
    confirmedTitle: '본인 확인 완료',
    confirmed: '앱으로 돌아가 마무리하세요. 이 창은 닫아도 됩니다.',
  },
  th: {
    restartedSubject: 'ตู้นิรภัย {brand} ของคุณถูกเริ่มใหม่',
    restarted:
      'ตู้นิรภัย {brand} ของคุณถูกเริ่มใหม่เมื่อ {when} จากอุปกรณ์ "{device}" เป็นตู้นิรภัยใหม่ที่ว่างเปล่า รายการเดิมยังคงถูกปิดผนึกและจะไม่กลับมา และอุปกรณ์อื่นของคุณไม่อยู่ในตู้นี้อีกต่อไป',
    firstSubject: 'ตู้นิรภัย {brand} ของคุณถูกตั้งค่าแล้ว',
    first:
      'ตู้นิรภัย {brand} ของคุณถูกตั้งค่าเมื่อ {when} บนอุปกรณ์ "{device}" หลังจากที่คุณยืนยันตัวตน',
    notYou:
      'ไม่ใช่คุณใช่ไหม เปลี่ยนรหัสผ่านทันที แล้วไปที่ การตั้งค่า → บัญชี → อุปกรณ์ที่ลงชื่อเข้าใช้ เพื่อสิ้นสุดเซสชันที่คุณไม่รู้จัก',
    confirmedTitle: 'ยืนยันตัวตนแล้ว',
    confirmed: 'กลับไปที่แอปเพื่อทำให้เสร็จ คุณปิดหน้าต่างนี้ได้',
  },
  'zh-Hans': {
    restartedSubject: '你的 {brand} 保险库已重新开始',
    restarted:
      '你的 {brand} 保险库已于 {when} 在设备“{device}”上重新开始。这是一个新的空保险库：之前的项目仍保持密封且不会回来，你的其他设备也不再属于它。',
    firstSubject: '你的 {brand} 保险库已设置',
    first: '在你确认身份后，你的 {brand} 保险库已于 {when} 在设备“{device}”上设置。',
    notYou: '不是你？请立即更改密码，然后在 设置 → 账户 → 已登录设备 中结束你不认识的会话。',
    confirmedTitle: '身份已确认',
    confirmed: '返回应用完成操作。你可以关闭此窗口。',
  },
  'zh-Hant': {
    restartedSubject: '你的 {brand} 保險庫已重新開始',
    restarted:
      '你的 {brand} 保險庫已於 {when} 在裝置「{device}」上重新開始。這是一個新的空保險庫：之前的項目仍保持密封且不會回來，你的其他裝置也不再屬於它。',
    firstSubject: '你的 {brand} 保險庫已設定',
    first: '在你確認身分後，你的 {brand} 保險庫已於 {when} 在裝置「{device}」上設定。',
    notYou: '不是你？請立即變更密碼，然後在 設定 → 帳號 → 已登入的裝置 中結束你不認得的工作階段。',
    confirmedTitle: '身分已確認',
    confirmed: '返回 App 完成操作。你可以關閉此視窗。',
  },
}

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(brand|when|device)\}/g, (_, key: string) => values[key] ?? '')

/** The account's mail, in its saved language (English when it has none the apps ship). */
export function restartMail(
  language: string | null | undefined,
  at: { brand: string; when: string; device: string; hadVault: boolean },
) {
  const copy = COPY[normalizeLanguage(language) ?? 'en']
  const values = { brand: at.brand, when: at.when, device: at.device }

  return {
    subject: fill(at.hadVault ? copy.restartedSubject : copy.firstSubject, values),
    line: fill(at.hadVault ? copy.restarted : copy.first, values),
    notYou: copy.notYou,
  }
}

/** The browser page after the provider confirmed who it is, in the browser's language. */
export function confirmedPage(acceptLanguage: string | null | undefined) {
  const language = languageFromAcceptLanguage(acceptLanguage) ?? 'en'
  const copy = COPY[language]

  return { language, title: copy.confirmedTitle, line: copy.confirmed }
}

export const RESTART_COPY_LANGUAGES = Object.keys(COPY)
