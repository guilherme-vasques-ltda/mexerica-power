// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// How a field for a secret or a document is called, in the 21 languages. Entries are folded as
// `fold.ts` leaves them: the start of a word, or the whole word when it ends in `$`. `JOINED` is for
// scripts without spaces, found anywhere.
const STARTS = `
  password passwd passcode passphrase pass$ pwd$ pin$ otp$ 2fa$ mfa$ totp$ token secret cvv cvc cvn csc$
  security\\scode security\\squestion security\\sanswer verification\\s?code access\\scode auth\\w*\\scode code$ codes$
  api\\skey access\\skey private\\skey secret\\skey license\\skey recovery seed$ mnemonic card$ credit\\scard debit\\scard
  card\\snumber expir expiry ssn$ social\\ssecurity tax\\sid passport routing\\snumber iban$ account\\snumber
  senha palavra-passe palavra\\spasse segredo codigo cod$ mm\\s?/\\s?(?:aa|yy|jj|гг) chave$ chaves$ pix$ cartao validade vencimento cpf$ cnpj$ rg$
  cnh$ nif$ documento passaporte recuperacao frase\\ssecreta resposta\\ssecreta pergunta\\sde\\sseguranca numero\\sda\\sconta
  contrasena contrasen clave$ claves$ tarjeta caducidad dni$ nie$ cuit$ cuil$ curp$ rut$ pasaporte recuperacion
  respuesta\\sde\\sseguridad pregunta\\sde\\sseguridad cedula numero\\sde\\scuenta
  mot\\sde\\spasse mdp$ jeton cle$ carte$ cryptogramme echeance date\\sd'expiration expiration passeport numero\\sde\\scompte
  question\\ssecrete reponse\\ssecrete phrase\\sde\\srecuperation cle\\sde\\ssecours identite
  parola\\sd'ordine parola\\schiave codice carta$ scadenza recupero domanda\\sdi\\ssicurezza risposta\\ssegreta
  codice\\sfiscale passaporto chiave$
  passwort kennwort geheim schlussel pruf bestatigungscode sicherheitscode sicherheitsfrage sicherheitsantwort
  zugangscode karte$ kartennummer kreditkart ablaufdatum gultig ausweis reisepass steuer wiederherstellung kontonummer
  haslo kod$ kodu$ klucz karta$ karty$ numer\\skarty wazno pesel$ nip$ dowod paszport odzyskiw pytanie\\sbezpieczenstwa
  kata\\ssandi sandi$ kode$ kunci$ kartu$ kedaluwarsa kadaluarsa masa\\sberlaku ktp$ nik$ npwp$ paspor pemulihan
  pertanyaan\\skeamanan nomor\\srekening
  парол код$ коды$ кода$ пин токен секрет ключ карт срок\\sдейств инн$ снилс$ паспорт восстанов контрольный\\sвопрос
  коду$ термін\\sдії іпн$ рнокпп$ відновл контрольне\\sпитання
  पासवर्ड पिन$ कोड ओटीपी टोकन कार्ड सीवीवी समाप्ति वैधता आधार$ पैन$ पासपोर्ट रिकवरी गुप्त सुरक्षा\\sप्रश्न कुंजी
  পাসওয়ার্ড পাসওয়ার্ড পিন$ কোড ওটিপি টোকেন কার্ড সিভিভি মেয়াদ মেয়াদ এনআইডি পাসপোর্ট পুনরুদ্ধার গোপন নিরাপত্তা\\sপ্রশ্ন
  پاس\\sورڈ پاسورڈ پن$ کوڈ ٹوکن کارڈ میعاد شناختی پاسپورٹ بازیابی خفیہ سیکیورٹی\\sسوال
  ne'emi ne'enemi ayvu\\snemi papapy\\snemi kuatia\\sra'anga
`
const JOINED = `
  密码 密碼 口令 验证码 驗證碼 動態碼 动态码 安全码 安全碼 校验码 代码 代碼 令牌 密钥 密鑰 金鑰 卡号 卡號 信用卡 银行卡 有效期 到期 身份证
  身分證 护照 護照 恢复 復原碼 助记词 助記詞 安全问题 安全問題 识别码
  パスワード 暗証番号 認証コード 確認コード セキュリティコード コード トークン 秘密 カード番号 クレジットカード 有効期限 マイナンバー
  パスポート 旅券 リカバリー 復旧 秘密の質問 合言葉
  비밀번호 암호 핀번호 인증번호 인증코드 코드 보안코드 토큰 비밀 카드 유효기간 만료 주민등록 주민번호 여권 복구 보안질문
  รหัส พิน โทเค็น ความลับ บัตร หมดอายุ เลขประจำตัว หนังสือเดินทาง กู้คืน คำถามความปลอดภัย
`
const entries = (list: string) =>
  list
    .normalize('NFC')
    .trim()
    .split(/\s+/u)
    .map((entry) => entry.replace(/\$$/u, '(?![\\p{L}\\p{M}\\p{N}])'))

export const SECRET_WORD = new RegExp(
  `(?<![\\p{L}\\p{M}\\p{N}])(?:${entries(STARTS).join('|')})|${entries(JOINED).join('|')}`,
  'u',
)
/** "Postal code" and the like name a place, not a secret. */
export const PLACE_CODE = new RegExp(
  [
    String.raw`(?:postal|zip|area|country|discount|promo|coupon)\s?codes?`,
    String.raw`codigos?\s(?:postal|de\sarea|do\spais|promocional)`,
    String.raw`code\s(?:postal|promo)`,
    String.raw`postleitzahl`,
    String.raw`kod\spocztowy`,
    String.raw`kode\spos`,
    String.raw`почтовый\sкод`,
    String.raw`поштовий\sкод`,
    String.raw`邮政编码`,
    String.raw`郵遞區號`,
    String.raw`郵便番号`,
    String.raw`우편번호`,
    String.raw`รหัสไปรษณีย์`,
  ].join('|'),
  'u',
)
