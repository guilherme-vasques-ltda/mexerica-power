const LANGUAGE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u

/** A language tag the app sent, or English. */
export function callLanguage(value: unknown): string {
  return typeof value === 'string' && value.length <= 35 && LANGUAGE.test(value) ? value : 'en'
}

/** The sentence a voice preview says, in the app's language where we have it. */
export function previewSentence(language: string): string {
  const base = language.toLowerCase().split('-')[0]

  if (base === 'pt')
    return 'Olá! Esta é a minha voz. Posso levar seus pedidos ao bot e ler as respostas para você.'
  if (base === 'es')
    return '¡Hola! Esta es mi voz. Puedo llevar tus pedidos al bot y leerte sus respuestas.'
  if (base === 'fr')
    return 'Bonjour ! Voici ma voix. Je peux transmettre vos demandes au bot et vous lire ses réponses.'
  if (base === 'ja')
    return 'こんにちは。これが私の声です。あなたの依頼をボットに伝えて、返事を読み上げます。'
  if (base === 'ko') return '안녕하세요! 제 목소리예요. 요청을 봇에게 전하고 답변을 읽어 드릴게요.'
  if (base === 'id')
    return 'Halo! Ini suaraku. Aku bisa menyampaikan permintaanmu ke bot dan membacakan jawabannya.'
  if (base === 'th')
    return 'สวัสดี! นี่คือเสียงของฉัน ฉันส่งคำขอของคุณไปยังบอทและอ่านคำตอบให้ฟังได้'
  if (base === 'zh') {
    return /-(tw|hk|mo|hant)\b/u.test(language.toLowerCase())
      ? '你好！這是我的聲音。我可以把你的請求轉給機器人，並為你朗讀回覆。'
      : '你好！这是我的声音。我可以把你的请求转给机器人，并为你朗读回复。'
  }

  return 'Hi! This is my voice. I can take your requests to the Bot and read its answers to you.'
}
