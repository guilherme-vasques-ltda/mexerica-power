/* eslint-disable max-lines */
import type { Locale } from '../../i18n/languages.ts'

// Live pauses for missing usage and for the cost margin, in every app locale (English key).
export const LIVE_PAUSE_PT_BR = {
  'Live paused: {provider} stopped reporting usage':
    'Live pausado: {provider} parou de informar o uso',
  'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
    'Sem números de uso atualizados, não consigo manter o custo abaixo do teto, então pausei. Você pode continuar o Live ou encerrar.',
  'Live comes back on its own when you leave here.': 'O Live volta sozinho quando você sair daqui.',
  'Live paused: close to the cost cap': 'Live pausado: perto do teto de custo',
  'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
    'Pausei em cerca de {spent} de {cap} (estimativa), para o próximo trecho não passar do teto. Aumente o teto em Configurações › Skyberga para continuar.',
  'Live paused: Natural conversation (beta) disconnected':
    'Live pausado: a Conversa natural (beta) desconectou',
  'The connection to Natural conversation (beta) dropped. I did not switch providers.':
    'A conexão com a Conversa natural (beta) caiu. Não troquei de provedor.',
  'Usage numbers stopped arriving': 'Os números de uso pararam de chegar',
  'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
    'Sem números de uso atualizados, não consigo manter o custo abaixo do teto, então o Live continua pausado. Você pode tentar de novo ou encerrar o Live.',
} as const

export type LivePauseKey = keyof typeof LIVE_PAUSE_PT_BR

export const LIVE_PAUSE_LOCALES: Record<Exclude<Locale, 'en'>, Record<LivePauseKey, string>> = {
  'pt-BR': LIVE_PAUSE_PT_BR,
  es: {
    'Live paused: {provider} stopped reporting usage':
      'Live en pausa: {provider} dejó de informar el uso',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Sin datos de uso actualizados no puedo mantener el costo por debajo del límite, así que pausé. Puedes continuar el Live o terminarlo.',
    'Live comes back on its own when you leave here.': 'Live vuelve solo cuando salgas de aquí.',
    'Live paused: close to the cost cap': 'Live en pausa: cerca del límite de costo',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Pausé en unos {spent} de {cap} (estimación), para que el siguiente tramo no pase el límite. Sube el límite en Configuración › Skyberga para seguir.',
    'Live paused: Natural conversation (beta) disconnected':
      'Live en pausa: Conversación natural (beta) se desconectó',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'Se cortó la conexión con Conversación natural (beta). No cambié de proveedor.',
    'Usage numbers stopped arriving': 'Dejaron de llegar los datos de uso',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'Sin datos de uso actualizados no puedo mantener el costo por debajo del límite, así que Live sigue en pausa. Puedes intentarlo de nuevo o terminar el Live.',
  },
  'es-AR': {
    'Live paused: {provider} stopped reporting usage':
      'Live en pausa: {provider} dejó de informar el uso',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Sin datos de uso actualizados no puedo mantener el costo por debajo del límite, así que pausé. Podés continuar el Live o terminarlo.',
    'Live comes back on its own when you leave here.': 'Live vuelve solo cuando salgas de acá.',
    'Live paused: close to the cost cap': 'Live en pausa: cerca del límite de costo',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Pausé en unos {spent} de {cap} (estimación), para que el próximo tramo no pase el límite. Subí el límite en Configuración › Skyberga para seguir.',
    'Live paused: Natural conversation (beta) disconnected':
      'Live en pausa: Conversación natural (beta) se desconectó',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'Se cortó la conexión con Conversación natural (beta). No cambié de proveedor.',
    'Usage numbers stopped arriving': 'Dejaron de llegar los datos de uso',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'Sin datos de uso actualizados no puedo mantener el costo por debajo del límite, así que Live sigue en pausa. Podés intentarlo de nuevo o terminar el Live.',
  },
  fr: {
    'Live paused: {provider} stopped reporting usage':
      'Live en pause : {provider} ne communique plus l’utilisation',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Sans chiffres d’utilisation à jour, je ne peux pas garder le coût sous le plafond, alors j’ai mis en pause. Vous pouvez reprendre Live ou l’arrêter.',
    'Live comes back on its own when you leave here.':
      'Live reprend tout seul quand vous quittez cet endroit.',
    'Live paused: close to the cost cap': 'Live en pause : proche du plafond de coût',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'J’ai mis en pause à environ {spent} sur {cap} (estimation), pour que la suite ne dépasse pas le plafond. Augmentez le plafond dans Paramètres › Skyberga pour continuer.',
    'Live paused: Natural conversation (beta) disconnected':
      'Live en pause : Conversation naturelle (bêta) s’est déconnectée',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'La connexion à Conversation naturelle (bêta) a été coupée. Je n’ai pas changé de fournisseur.',
    'Usage numbers stopped arriving': 'Les chiffres d’utilisation n’arrivent plus',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'Sans chiffres d’utilisation à jour, je ne peux pas garder le coût sous le plafond, donc Live reste en pause. Vous pouvez réessayer ou arrêter Live.',
  },
  'zh-TW': {
    'Live paused: {provider} stopped reporting usage': 'Live 已暫停：{provider} 停止回報用量',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      '沒有最新的用量數據，我無法讓費用維持在上限以下，所以先暫停。你可以繼續 Live 或結束。',
    'Live comes back on its own when you leave here.': '你離開這裡後，Live 會自動繼續。',
    'Live paused: close to the cost cap': 'Live 已暫停：接近費用上限',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      '我在約 {spent} / {cap}（估算）時暫停，以免下一段超過上限。請到「設定 › Skyberga」調高上限後再繼續。',
    'Live paused: Natural conversation (beta) disconnected':
      'Live 已暫停：自然對話（測試版）已斷線',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      '與自然對話（測試版）的連線中斷了。我沒有更換供應商。',
    'Usage numbers stopped arriving': '用量數據停止傳來',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      '沒有最新的用量數據，我無法讓費用維持在上限以下，所以 Live 仍暫停中。你可以再試一次或結束 Live。',
  },
  'zh-CN': {
    'Live paused: {provider} stopped reporting usage': 'Live 已暂停：{provider} 停止报告用量',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      '没有最新的用量数据，我无法让费用保持在上限以下，所以先暂停。你可以继续 Live 或结束。',
    'Live comes back on its own when you leave here.': '你离开这里后，Live 会自动继续。',
    'Live paused: close to the cost cap': 'Live 已暂停：接近费用上限',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      '我在约 {spent} / {cap}（估算）时暂停，以免下一段超过上限。请在“设置 › Skyberga”中提高上限后继续。',
    'Live paused: Natural conversation (beta) disconnected':
      'Live 已暂停：自然对话（测试版）已断开',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      '与自然对话（测试版）的连接断了。我没有更换提供商。',
    'Usage numbers stopped arriving': '用量数据停止传来',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      '没有最新的用量数据，我无法让费用保持在上限以下，所以 Live 仍处于暂停。你可以再试一次或结束 Live。',
  },
  ja: {
    'Live paused: {provider} stopped reporting usage':
      'Live を一時停止しました：{provider} が使用量を報告しなくなりました',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      '最新の使用量がないと費用を上限内に保てないため、一時停止しました。Live を続けるか、終了できます。',
    'Live comes back on its own when you leave here.': 'ここを離れると Live は自動で再開します。',
    'Live paused: close to the cost cap': 'Live を一時停止しました：費用の上限が近づいています',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      '次の区間で上限を超えないよう、約 {spent} / {cap}（概算）で一時停止しました。続けるには「設定 › Skyberga」で上限を上げてください。',
    'Live paused: Natural conversation (beta) disconnected':
      'Live を一時停止しました：自然な会話（ベータ）が切断されました',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      '自然な会話（ベータ）との接続が切れました。プロバイダーは切り替えていません。',
    'Usage numbers stopped arriving': '使用量が届かなくなりました',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      '最新の使用量がないと費用を上限内に保てないため、Live は一時停止のままです。もう一度試すか、Live を終了できます。',
  },
  ko: {
    'Live paused: {provider} stopped reporting usage':
      'Live 일시 중지: {provider}가 사용량을 보내지 않음',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      '최신 사용량 없이는 비용을 한도 안에 둘 수 없어 일시 중지했습니다. Live를 계속하거나 끝낼 수 있습니다.',
    'Live comes back on its own when you leave here.':
      '여기에서 나가면 Live가 자동으로 다시 시작됩니다.',
    'Live paused: close to the cost cap': 'Live 일시 중지: 비용 한도에 가까움',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      '다음 구간이 한도를 넘지 않도록 약 {spent} / {cap}(추정)에서 일시 중지했습니다. 계속하려면 설정 › Skyberga에서 한도를 올리세요.',
    'Live paused: Natural conversation (beta) disconnected':
      'Live 일시 중지: 자연스러운 대화(베타) 연결이 끊김',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      '자연스러운 대화(베타)와의 연결이 끊겼습니다. 제공자를 바꾸지 않았습니다.',
    'Usage numbers stopped arriving': '사용량 정보가 더 이상 오지 않음',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      '최신 사용량 없이는 비용을 한도 안에 둘 수 없어 Live가 일시 중지 상태로 남아 있습니다. 다시 시도하거나 Live를 끝낼 수 있습니다.',
  },
  th: {
    'Live paused: {provider} stopped reporting usage':
      'Live หยุดชั่วคราว: {provider} หยุดรายงานการใช้งาน',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'ไม่มีตัวเลขการใช้งานล่าสุด จึงคุมค่าใช้จ่ายให้อยู่ใต้เพดานไม่ได้ เลยหยุดไว้ก่อน คุณจะใช้ Live ต่อหรือจบก็ได้',
    'Live comes back on its own when you leave here.': 'Live จะกลับมาเองเมื่อคุณออกจากที่นี่',
    'Live paused: close to the cost cap': 'Live หยุดชั่วคราว: ใกล้ถึงเพดานค่าใช้จ่าย',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'หยุดไว้ที่ประมาณ {spent} จาก {cap} (ค่าประมาณ) เพื่อไม่ให้ช่วงถัดไปเกินเพดาน เพิ่มเพดานได้ที่ การตั้งค่า › Skyberga เพื่อใช้งานต่อ',
    'Live paused: Natural conversation (beta) disconnected':
      'Live หยุดชั่วคราว: การสนทนาแบบเป็นธรรมชาติ (เบต้า) ขาดการเชื่อมต่อ',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'การเชื่อมต่อกับ การสนทนาแบบเป็นธรรมชาติ (เบต้า) หลุด ฉันไม่ได้เปลี่ยนผู้ให้บริการ',
    'Usage numbers stopped arriving': 'ตัวเลขการใช้งานหยุดส่งมา',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'ไม่มีตัวเลขการใช้งานล่าสุด จึงคุมค่าใช้จ่ายให้อยู่ใต้เพดานไม่ได้ Live จึงยังหยุดอยู่ คุณลองอีกครั้งหรือจบ Live ก็ได้',
  },
  id: {
    'Live paused: {provider} stopped reporting usage':
      'Live dijeda: {provider} berhenti melaporkan pemakaian',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Tanpa angka pemakaian terbaru, saya tidak bisa menjaga biaya di bawah batas, jadi saya menjeda. Anda bisa melanjutkan Live atau mengakhirinya.',
    'Live comes back on its own when you leave here.':
      'Live lanjut sendiri setelah kamu keluar dari sini.',
    'Live paused: close to the cost cap': 'Live dijeda: hampir mencapai batas biaya',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Saya menjeda di sekitar {spent} dari {cap} (perkiraan), agar bagian berikutnya tidak melewati batas. Naikkan batas di Pengaturan › Skyberga untuk melanjutkan.',
    'Live paused: Natural conversation (beta) disconnected':
      'Live dijeda: Percakapan alami (beta) terputus',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'Koneksi ke Percakapan alami (beta) terputus. Saya tidak mengganti penyedia.',
    'Usage numbers stopped arriving': 'Angka pemakaian berhenti masuk',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'Tanpa angka pemakaian terbaru, saya tidak bisa menjaga biaya di bawah batas, jadi Live tetap dijeda. Anda bisa mencoba lagi atau mengakhiri Live.',
  },
  'pt-PT': {
    'Live paused: {provider} stopped reporting usage':
      'Live em pausa: {provider} deixou de indicar a utilização',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Sem números de utilização atualizados, não consigo manter o custo abaixo do limite, por isso fiz uma pausa. Pode continuar o Live ou terminá-lo.',
    'Live comes back on its own when you leave here.': 'O Live volta sozinho quando saíres daqui.',
    'Live paused: close to the cost cap': 'Live em pausa: perto do limite de custo',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Fiz uma pausa em cerca de {spent} de {cap} (estimativa), para o próximo troço não passar o limite. Aumente o limite em Definições › Skyberga para continuar.',
    'Live paused: Natural conversation (beta) disconnected':
      'Live em pausa: a Conversa natural (beta) desligou-se',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'A ligação à Conversa natural (beta) caiu. Não troquei de fornecedor.',
    'Usage numbers stopped arriving': 'Os números de utilização deixaram de chegar',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'Sem números de utilização atualizados, não consigo manter o custo abaixo do limite, por isso o Live continua em pausa. Pode tentar de novo ou terminar o Live.',
  },
  hi: {
    'Live paused: {provider} stopped reporting usage':
      'Live रुका: {provider} ने उपयोग बताना बंद किया',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'ताज़ा उपयोग आँकड़ों के बिना मैं लागत को सीमा के भीतर नहीं रख सकता, इसलिए रोक दिया। आप Live जारी रख सकते हैं या खत्म कर सकते हैं।',
    'Live comes back on its own when you leave here.':
      'यहाँ से बाहर जाते ही Live अपने आप फिर शुरू हो जाएगा।',
    'Live paused: close to the cost cap': 'Live रुका: लागत सीमा के करीब',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'अगला हिस्सा सीमा पार न करे, इसलिए मैंने लगभग {spent} / {cap} (अनुमान) पर रोका। जारी रखने के लिए सेटिंग्स › Skyberga में सीमा बढ़ाएँ।',
    'Live paused: Natural conversation (beta) disconnected':
      'Live रुका: स्वाभाविक बातचीत (बीटा) डिस्कनेक्ट हो गई',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'स्वाभाविक बातचीत (बीटा) से कनेक्शन टूट गया। मैंने प्रदाता नहीं बदला।',
    'Usage numbers stopped arriving': 'उपयोग के आँकड़े आने बंद हो गए',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'ताज़ा उपयोग आँकड़ों के बिना मैं लागत को सीमा के भीतर नहीं रख सकता, इसलिए Live रुका रहेगा। आप फिर कोशिश कर सकते हैं या Live खत्म कर सकते हैं।',
  },
  it: {
    'Live paused: {provider} stopped reporting usage':
      'Live in pausa: {provider} ha smesso di indicare l’utilizzo',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Senza dati di utilizzo aggiornati non posso tenere il costo sotto il limite, quindi ho messo in pausa. Puoi continuare il Live o terminarlo.',
    'Live comes back on its own when you leave here.': 'Live riprende da solo quando esci da qui.',
    'Live paused: close to the cost cap': 'Live in pausa: vicino al limite di costo',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Ho messo in pausa a circa {spent} su {cap} (stima), perché il tratto successivo non superasse il limite. Alza il limite in Impostazioni › Skyberga per continuare.',
    'Live paused: Natural conversation (beta) disconnected':
      'Live in pausa: Conversazione naturale (beta) si è disconnessa',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'La connessione con Conversazione naturale (beta) è caduta. Non ho cambiato fornitore.',
    'Usage numbers stopped arriving': 'I dati di utilizzo non arrivano più',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'Senza dati di utilizzo aggiornati non posso tenere il costo sotto il limite, quindi Live resta in pausa. Puoi riprovare o terminare il Live.',
  },
  bn: {
    'Live paused: {provider} stopped reporting usage':
      'Live স্থগিত: {provider} ব্যবহারের তথ্য পাঠানো বন্ধ করেছে',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'হালনাগাদ ব্যবহারের তথ্য ছাড়া খরচ সীমার নিচে রাখতে পারি না, তাই থামিয়েছি। আপনি Live চালিয়ে যেতে বা শেষ করতে পারেন।',
    'Live comes back on its own when you leave here.':
      'আপনি এখান থেকে বেরিয়ে গেলে Live নিজে থেকেই আবার চালু হবে।',
    'Live paused: close to the cost cap': 'Live স্থগিত: খরচের সীমার কাছাকাছি',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'পরের অংশ যেন সীমা না ছাড়ায়, তাই প্রায় {spent} / {cap} (আনুমানিক)-এ থামিয়েছি। চালিয়ে যেতে সেটিংস › Skyberga-তে সীমা বাড়ান।',
    'Live paused: Natural conversation (beta) disconnected':
      'Live স্থগিত: স্বাভাবিক কথোপকথন (বিটা) সংযোগ হারিয়েছে',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'স্বাভাবিক কথোপকথন (বিটা)-এর সঙ্গে সংযোগ কেটে গেছে। আমি প্রদানকারী বদলাইনি।',
    'Usage numbers stopped arriving': 'ব্যবহারের তথ্য আসা বন্ধ হয়েছে',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'হালনাগাদ ব্যবহারের তথ্য ছাড়া খরচ সীমার নিচে রাখতে পারি না, তাই Live স্থগিত থাকছে। আবার চেষ্টা করতে বা Live শেষ করতে পারেন।',
  },
  ru: {
    'Live paused: {provider} stopped reporting usage':
      'Live на паузе: {provider} перестал сообщать расход',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Без свежих данных о расходе я не могу удерживать стоимость ниже лимита, поэтому поставил паузу. Можно продолжить Live или завершить его.',
    'Live comes back on its own when you leave here.':
      'Live продолжится сам, когда вы уйдёте отсюда.',
    'Live paused: close to the cost cap': 'Live на паузе: близко к лимиту расходов',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Я поставил паузу примерно на {spent} из {cap} (оценка), чтобы следующий отрезок не превысил лимит. Повысьте лимит в Настройках › Skyberga, чтобы продолжить.',
    'Live paused: Natural conversation (beta) disconnected':
      'Live на паузе: Естественный разговор (бета) отключился',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'Соединение с «Естественный разговор (бета)» прервалось. Я не менял провайдера.',
    'Usage numbers stopped arriving': 'Данные о расходе перестали приходить',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'Без свежих данных о расходе я не могу удерживать стоимость ниже лимита, поэтому Live остаётся на паузе. Можно попробовать снова или завершить Live.',
  },
  ur: {
    'Live paused: {provider} stopped reporting usage':
      'Live روک دیا گیا: {provider} نے استعمال بتانا بند کر دیا',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'تازہ استعمال کے اعداد کے بغیر میں لاگت کو حد سے نیچے نہیں رکھ سکتا، اس لیے روک دیا۔ آپ Live جاری رکھ سکتے ہیں یا ختم کر سکتے ہیں۔',
    'Live comes back on its own when you leave here.':
      'یہاں سے نکلتے ہی Live خود بخود دوبارہ شروع ہو جائے گا۔',
    'Live paused: close to the cost cap': 'Live روک دیا گیا: لاگت کی حد کے قریب',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'اگلا حصہ حد سے آگے نہ جائے، اس لیے تقریباً {spent} از {cap} (تخمینہ) پر روک دیا۔ جاری رکھنے کے لیے ترتیبات › Skyberga میں حد بڑھائیں۔',
    'Live paused: Natural conversation (beta) disconnected':
      'Live روک دیا گیا: قدرتی گفتگو (بیٹا) کا رابطہ ٹوٹ گیا',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'قدرتی گفتگو (بیٹا) سے کنکشن ٹوٹ گیا۔ میں نے فراہم کنندہ نہیں بدلا۔',
    'Usage numbers stopped arriving': 'استعمال کے اعداد آنا بند ہو گئے',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'تازہ استعمال کے اعداد کے بغیر میں لاگت کو حد سے نیچے نہیں رکھ سکتا، اس لیے Live رکا ہوا ہے۔ آپ دوبارہ کوشش کر سکتے ہیں یا Live ختم کر سکتے ہیں۔',
  },
  gn: {
    'Live paused: {provider} stopped reporting usage':
      'Live opyta: {provider} ndohechaukavéima mba’e ojeporúva',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Ndaipóri jave papapy pyahu ojeporúva rehegua, ndaikatúi amantene hepy límite guýpe, upévare apyta. Ikatu ehupyty jey Live térã emohu’ã.',
    'Live comes back on its own when you leave here.':
      'Live oho jey ijeheguiete resẽ vove ko’águi.',
    'Live paused: close to the cost cap': 'Live opyta: hi’aguĩma hepy límite-gui',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Apyta {spent} rupi {cap} guive (ñeha’ãmbyre), ani haguã pe pehẽ oúva ohasa límite. Emyasãi límite Ñemboheko › Skyberga-pe eguata haguã.',
    'Live paused: Natural conversation (beta) disconnected':
      'Live opyta: Ñemongeta hekópe (beta) oñesẽ',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'Pe ñembojoaju Ñemongeta hekópe (beta) ndive oñekytĩ. Ndamoambuéi proveedor.',
    'Usage numbers stopped arriving': 'Papapy ojeporúva ndoúvéima',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'Ndaipóri jave papapy pyahu ojeporúva rehegua, ndaikatúi amantene hepy límite guýpe, upévare Live opyta gueteri. Ikatu eha’ã jey térã emohu’ã Live.',
  },
  de: {
    'Live paused: {provider} stopped reporting usage':
      'Live pausiert: {provider} meldet keine Nutzung mehr',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Ohne aktuelle Nutzungsdaten kann ich die Kosten nicht unter dem Limit halten, deshalb habe ich pausiert. Du kannst Live fortsetzen oder beenden.',
    'Live comes back on its own when you leave here.':
      'Live geht von selbst weiter, sobald du hier rausgehst.',
    'Live paused: close to the cost cap': 'Live pausiert: nahe am Kostenlimit',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Ich habe bei etwa {spent} von {cap} (Schätzung) pausiert, damit der nächste Abschnitt das Limit nicht überschreitet. Erhöhe das Limit in Einstellungen › Skyberga, um fortzufahren.',
    'Live paused: Natural conversation (beta) disconnected':
      'Live pausiert: Natürliches Gespräch (Beta) wurde getrennt',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'Die Verbindung zu Natürliches Gespräch (Beta) ist abgebrochen. Ich habe den Anbieter nicht gewechselt.',
    'Usage numbers stopped arriving': 'Nutzungsdaten kommen nicht mehr an',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'Ohne aktuelle Nutzungsdaten kann ich die Kosten nicht unter dem Limit halten, deshalb bleibt Live pausiert. Du kannst es erneut versuchen oder Live beenden.',
  },
  pl: {
    'Live paused: {provider} stopped reporting usage':
      'Live wstrzymany: {provider} przestał podawać zużycie',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Bez aktualnych danych o zużyciu nie utrzymam kosztu poniżej limitu, więc wstrzymałem. Możesz kontynuować Live albo go zakończyć.',
    'Live comes back on its own when you leave here.': 'Live wznowi się sam, gdy stąd wyjdziesz.',
    'Live paused: close to the cost cap': 'Live wstrzymany: blisko limitu kosztów',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Wstrzymałem przy około {spent} z {cap} (szacunek), żeby kolejny odcinek nie przekroczył limitu. Podnieś limit w Ustawieniach › Skyberga, aby kontynuować.',
    'Live paused: Natural conversation (beta) disconnected':
      'Live wstrzymany: Naturalna rozmowa (beta) rozłączyła się',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'Połączenie z Naturalna rozmowa (beta) zostało przerwane. Nie zmieniłem dostawcy.',
    'Usage numbers stopped arriving': 'Dane o zużyciu przestały docierać',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'Bez aktualnych danych o zużyciu nie utrzymam kosztu poniżej limitu, więc Live pozostaje wstrzymany. Możesz spróbować ponownie albo zakończyć Live.',
  },
  uk: {
    'Live paused: {provider} stopped reporting usage':
      'Live на паузі: {provider} перестав повідомляти використання',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Без свіжих даних про використання я не можу тримати витрати нижче ліміту, тому поставив паузу. Можна продовжити Live або завершити його.',
    'Live comes back on its own when you leave here.':
      'Live продовжить сам, щойно ви вийдете звідси.',
    'Live paused: close to the cost cap': 'Live на паузі: близько до ліміту витрат',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Я поставив паузу приблизно на {spent} з {cap} (оцінка), щоб наступний відрізок не перевищив ліміт. Збільште ліміт у Налаштуваннях › Skyberga, щоб продовжити.',
    'Live paused: Natural conversation (beta) disconnected':
      'Live на паузі: Природна розмова (бета) від’єдналася',
    'The connection to Natural conversation (beta) dropped. I did not switch providers.':
      'З’єднання з «Природна розмова (бета)» обірвалося. Я не змінював провайдера.',
    'Usage numbers stopped arriving': 'Дані про використання перестали надходити',
    'Without fresh usage numbers I cannot keep the cost under the cap, so Live stays paused. You can try again or end Live.':
      'Без свіжих даних про використання я не можу тримати витрати нижче ліміту, тому Live лишається на паузі. Можна спробувати знову або завершити Live.',
  },
}
