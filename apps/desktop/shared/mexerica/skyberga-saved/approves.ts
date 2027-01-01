// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Controls that answer in the name of the person, such as "Approve" and "Decline": a saved request
// asks before each of them, every time. A word about what was already answered is not one.

const either = (words: string) => words.trim().replace(/\s+/gu, '|')
/** Whole words, in the scripts that part them with spaces. */
const WORDS = either(`
  approve authori[sz]e allow permit accept agree consent grant confirm reject decline deny refuse
  disallow sign(?!\\s*(?:in|up|out|on|off)(?!\\p{L}))
  aprovar aprove aprova autorizar autorize autoriza permitir permita permite aceitar aceite aceito
  concordar concordo consentir conceder conceda confirmar confirme confirma confirmo recusar recuse
  rejeitar rejeite negar negue
  aprobar apruebe aprueba autorice aceptar acepte acepta acepto conceder rechazar rechace rechaza
  denegar
  approuver approuvez autoriser autorisez permettre accepter acceptez accepte accorder confirmer
  confirmez refuser refusez rejeter
  approva approvare autorizza autorizzare consenti consentire permetti accetta accettare accetto
  conferma confermare rifiuta rifiutare nega
  genehmigen freigeben autorisieren erlauben zulassen akzeptieren annehmen zustimmen gestatten
  bestätigen ablehnen verweigern
  zatwierdź zaakceptuj akceptuj akceptuję autoryzuj zezwól zezwalaj pozwól zgadzam potwierdź
  odrzuć odmów
  одобрить утвердить разрешить принять согласиться согласен согласна подтвердить авторизовать
  отклонить отказать запретить
  схвалити затвердити дозволити прийняти погодитися погоджуюся підтвердити авторизувати відхилити
  відмовити заборонити
  setujui izinkan terima konfirmasi otorisasi tolak
  स्वीकृत स्वीकार अनुमोदित अनुमति मंज़ूर मंजूर पुष्टि अस्वीकार
  অনুমোদন অনুমতি গ্রহণ সম্মতি নিশ্চিত প্রত্যাখ্যান
  منظور اجازت قبول تصدیق مسترد
  emoneĩ eheja emboaje embotove
`)
/** Found anywhere, unless what follows says that it is over, a list or a person. */
const JOINED = either(`
  承認 許可 同意 受け入れ 確認する 拒否 却下 승인 허용 동의 수락 확인 거부 거절
  อนุมัติ อนุญาต ยอมรับ ยินยอม ยืนยัน ปฏิเสธ
  批准 授权 允许 接受 确认 拒绝 授權 允許 核准 確認 拒絕
`)
const OVER = '(?!済|待|者|一覧|履歴|됨|된|대기|자|내역|记录|記錄|แล้ว)'
const APPROVES = new RegExp(
  `(?<![\\p{L}\\p{M}\\p{N}])(?:${WORDS})(?![\\p{L}\\p{M}\\p{N}])|(?:${JOINED})${OVER}`,
  'u',
)

export const approves = (label: string) => APPROVES.test(label.normalize('NFC').toLowerCase())

/** Whether doing this step again asks the person first. */
export const asksToApprove = (step: { action: string; label?: string; menu?: string }) =>
  ((step.action === 'click' || step.action === 'double_click') && approves(step.label ?? '')) ||
  (step.action === 'menu' && approves(step.menu?.split('>').at(-1) ?? ''))
