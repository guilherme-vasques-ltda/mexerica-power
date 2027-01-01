// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a field or a sentence says when a secret or an ID document follows, in every language.
export const CUE_WORDS = [
  // en
  'password|passwd|pwd|passcode|passphrase|code|token|pin|cvv|cvv2|cvc|card|card number|expiry|expiration|secret|api key|key|security answer|security question|recovery phrase|seed phrase|passport|ssn|otp',
  // pt
  'senha|código|segredo|chave|cartão|validade|cpf|cnpj|rg|documento|resposta de segurança|pergunta de segurança|frase de recuperação',
  // es
  'contraseña|clave|llave|tarjeta|vencimiento|caducidad|dni|nif|curp|rut|respuesta de seguridad|frase de recuperación',
  // fr
  "mot de passe|code secret|carte|numéro de carte|pièce d'identité|réponse de sécurité|phrase de récupération|clé|jeton",
  // de
  'passwort|kennwort|geheimzahl|karte|kartennummer|ablaufdatum|ausweis|sicherheitsantwort|wiederherstellungsphrase|schlüssel',
  // it
  "parola d'ordine|codice|codice fiscale|carta|scadenza|chiave|documento d'identità",
  // pl
  'hasło|hasła|kod|karta|pesel|klucz|ważności|dowód|dowodu',
  // ru, uk
  'пароль|пароля|код|пин|пин-код|пін|пін-код|карта|карты|картка|картки|срок действия|термін дії|паспорт|ключ|токен|секрет',
  // id
  'kata sandi|sandi|kode|kartu|kedaluwarsa|nik|ktp|kunci',
  // gn
  "ñe'ẽñemi|ñe'ẽ ñemi|kódigo",
].join('|')

/** Scripts that join words to what comes next, so no word edge is asked for. */
export const CUE_SCRIPTS = [
  'पासवर्ड|कोड|पिन|कार्ड|टोकन|कुंजी|आधार',
  'পাসওয়ার্ড|কোড|পিন|কার্ড|টোকেন|চাবি',
  'پاس ورڈ|پاسورڈ|کوڈ|پن کوڈ|کارڈ|ٹوکن|کلید|شناختی',
  '密码|密碼|口令|验证码|驗證碼|代码|代碼|卡号|卡號|有效期|身份证|身分證|密钥|金鑰|令牌|权杖|權杖|助记词|助記詞|安全码|安全碼',
  'パスワード|暗証番号|コード|トークン|カード|有効期限|マイナンバー|秘密の質問|復元フレーズ',
  '비밀번호|암호|코드|토큰|카드|유효기간|주민등록|복구 문구',
  'รหัส|โทเค็น|บัตร|วันหมดอายุ|คีย์',
].join('|')
