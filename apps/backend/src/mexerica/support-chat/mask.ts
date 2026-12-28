import { maskReportText } from '../support-tickets/mask'

/** "Password" in the languages the apps ship, as a person writes it before the value. */
const PASSWORD =
  '(?<!\\p{L})(?:senha|palavra-passe|password|passcode|contraseña|clave|mot de passe|passwort|kennwort|hasło|пароль|kata sandi|पासवर्ड|পাসওয়ার্ড|پاس ورڈ|รหัสผ่าน|パスワード|비밀번호|密码|密碼)'

const PASSWORD_RULES = [
  // "senha: x", "senha do wifi: x"
  {
    pattern: new RegExp(
      `(${PASSWORD}[^\\n:：=]{0,30}[:：=][ \\t]*)(?:"[^"\\r\\n]*"|'[^'\\r\\n]*'|\\S+)`,
      'giu',
    ),
    label: '$1[•••]',
  },
  // "minha senha é x1": a value with a digit or symbol, so "my password is not accepted" stays.
  {
    pattern: new RegExp(
      `(${PASSWORD}[^\\n:=]{0,30}?\\s(?:is|é|es|est|è|ist|to|adalah)\\s+)(?=\\S*[\\d@#$%&*!_])\\S+`,
      'giu',
    ),
    label: '$1[•••]',
  },
]

export function maskChatText(text: string): string {
  return PASSWORD_RULES.reduce(
    (value, { pattern, label }) => value.replace(pattern, label),
    maskReportText(text),
  )
}
