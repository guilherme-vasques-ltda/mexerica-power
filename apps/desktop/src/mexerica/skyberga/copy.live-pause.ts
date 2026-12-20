import type { Locale } from '../../i18n/languages.ts'

// Live pauses for missing usage and for the cost margin, in every app locale (English key).
export const LIVE_PAUSE_PT_BR = {
  'Live paused: {provider} stopped reporting usage':
    'Live pausado: {provider} parou de informar o uso',
  'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
    'Sem números de uso atualizados, não consigo manter o custo abaixo do teto, então pausei. Você pode continuar o Live ou encerrar.',
  'Live paused: close to the cost cap': 'Live pausado: perto do teto de custo',
  'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
    'Pausei em cerca de {spent} de {cap} (estimativa), para o próximo trecho não passar do teto. Aumente o teto em Configurações › Skyberga para continuar.',
} as const

export type LivePauseKey = keyof typeof LIVE_PAUSE_PT_BR

export const LIVE_PAUSE_LOCALES: Record<Exclude<Locale, 'en'>, Record<LivePauseKey, string>> = {
  'pt-BR': LIVE_PAUSE_PT_BR,
  es: {
    'Live paused: {provider} stopped reporting usage':
      'Live en pausa: {provider} dejó de informar el uso',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Sin datos de uso actualizados no puedo mantener el costo por debajo del límite, así que pausé. Puedes continuar el Live o terminarlo.',
    'Live paused: close to the cost cap': 'Live en pausa: cerca del límite de costo',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Pausé en unos {spent} de {cap} (estimación), para que el siguiente tramo no pase el límite. Sube el límite en Ajustes › Skyberga para seguir.',
  },
  'es-AR': {
    'Live paused: {provider} stopped reporting usage':
      'Live en pausa: {provider} dejó de informar el uso',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Sin datos de uso actualizados no puedo mantener el costo por debajo del límite, así que pausé. Podés continuar el Live o terminarlo.',
    'Live paused: close to the cost cap': 'Live en pausa: cerca del límite de costo',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Pausé en unos {spent} de {cap} (estimación), para que el próximo tramo no pase el límite. Subí el límite en Ajustes › Skyberga para seguir.',
  },
  fr: {
    'Live paused: {provider} stopped reporting usage':
      'Live en pause : {provider} ne communique plus l’utilisation',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Sans chiffres d’utilisation à jour, je ne peux pas garder le coût sous le plafond, alors j’ai mis en pause. Vous pouvez reprendre Live ou l’arrêter.',
    'Live paused: close to the cost cap': 'Live en pause : proche du plafond de coût',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'J’ai mis en pause à environ {spent} sur {cap} (estimation), pour que la suite ne dépasse pas le plafond. Augmentez le plafond dans Réglages › Skyberga pour continuer.',
  },
  'zh-TW': {
    'Live paused: {provider} stopped reporting usage': 'Live 已暫停：{provider} 停止回報用量',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      '沒有最新的用量數據，我無法讓費用維持在上限以下，所以先暫停。你可以繼續 Live 或結束。',
    'Live paused: close to the cost cap': 'Live 已暫停：接近費用上限',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      '我在約 {spent} / {cap}（估算）時暫停，以免下一段超過上限。請到「設定 › Skyberga」調高上限後再繼續。',
  },
  'zh-CN': {
    'Live paused: {provider} stopped reporting usage': 'Live 已暂停：{provider} 停止报告用量',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      '没有最新的用量数据，我无法让费用保持在上限以下，所以先暂停。你可以继续 Live 或结束。',
    'Live paused: close to the cost cap': 'Live 已暂停：接近费用上限',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      '我在约 {spent} / {cap}（估算）时暂停，以免下一段超过上限。请在“设置 › Skyberga”中提高上限后继续。',
  },
  ja: {
    'Live paused: {provider} stopped reporting usage':
      'Live を一時停止しました：{provider} が使用量を報告しなくなりました',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      '最新の使用量がないと費用を上限内に保てないため、一時停止しました。Live を続けるか、終了できます。',
    'Live paused: close to the cost cap': 'Live を一時停止しました：費用の上限が近づいています',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      '次の区間で上限を超えないよう、約 {spent} / {cap}（概算）で一時停止しました。続けるには「設定 › Skyberga」で上限を上げてください。',
  },
  ko: {
    'Live paused: {provider} stopped reporting usage':
      'Live 일시 중지: {provider}가 사용량을 보내지 않음',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      '최신 사용량 없이는 비용을 한도 안에 둘 수 없어 일시 중지했습니다. Live를 계속하거나 끝낼 수 있습니다.',
    'Live paused: close to the cost cap': 'Live 일시 중지: 비용 한도에 가까움',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      '다음 구간이 한도를 넘지 않도록 약 {spent} / {cap}(추정)에서 일시 중지했습니다. 계속하려면 설정 › Skyberga에서 한도를 올리세요.',
  },
  th: {
    'Live paused: {provider} stopped reporting usage':
      'Live หยุดชั่วคราว: {provider} หยุดรายงานการใช้งาน',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'ไม่มีตัวเลขการใช้งานล่าสุด จึงคุมค่าใช้จ่ายให้อยู่ใต้เพดานไม่ได้ เลยหยุดไว้ก่อน คุณจะใช้ Live ต่อหรือจบก็ได้',
    'Live paused: close to the cost cap': 'Live หยุดชั่วคราว: ใกล้ถึงเพดานค่าใช้จ่าย',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'หยุดไว้ที่ประมาณ {spent} จาก {cap} (ค่าประมาณ) เพื่อไม่ให้ช่วงถัดไปเกินเพดาน เพิ่มเพดานได้ที่ การตั้งค่า › Skyberga เพื่อใช้งานต่อ',
  },
  id: {
    'Live paused: {provider} stopped reporting usage':
      'Live dijeda: {provider} berhenti melaporkan pemakaian',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Tanpa angka pemakaian terbaru, saya tidak bisa menjaga biaya di bawah batas, jadi saya menjeda. Anda bisa melanjutkan Live atau mengakhirinya.',
    'Live paused: close to the cost cap': 'Live dijeda: hampir mencapai batas biaya',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Saya menjeda di sekitar {spent} dari {cap} (perkiraan), agar bagian berikutnya tidak melewati batas. Naikkan batas di Pengaturan › Skyberga untuk melanjutkan.',
  },
  'pt-PT': {
    'Live paused: {provider} stopped reporting usage':
      'Live em pausa: {provider} deixou de indicar a utilização',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Sem números de utilização atualizados, não consigo manter o custo abaixo do limite, por isso fiz uma pausa. Pode continuar o Live ou terminá-lo.',
    'Live paused: close to the cost cap': 'Live em pausa: perto do limite de custo',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Fiz uma pausa em cerca de {spent} de {cap} (estimativa), para o próximo troço não passar o limite. Aumente o limite em Definições › Skyberga para continuar.',
  },
  hi: {
    'Live paused: {provider} stopped reporting usage':
      'Live रुका: {provider} ने उपयोग बताना बंद किया',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'ताज़ा उपयोग आँकड़ों के बिना मैं लागत को सीमा के भीतर नहीं रख सकता, इसलिए रोक दिया। आप Live जारी रख सकते हैं या खत्म कर सकते हैं।',
    'Live paused: close to the cost cap': 'Live रुका: लागत सीमा के करीब',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'अगला हिस्सा सीमा पार न करे, इसलिए मैंने लगभग {spent} / {cap} (अनुमान) पर रोका। जारी रखने के लिए सेटिंग्स › Skyberga में सीमा बढ़ाएँ।',
  },
  it: {
    'Live paused: {provider} stopped reporting usage':
      'Live in pausa: {provider} ha smesso di indicare l’utilizzo',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Senza dati di utilizzo aggiornati non posso tenere il costo sotto il limite, quindi ho messo in pausa. Puoi continuare il Live o terminarlo.',
    'Live paused: close to the cost cap': 'Live in pausa: vicino al limite di costo',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Ho messo in pausa a circa {spent} su {cap} (stima), perché il tratto successivo non superasse il limite. Alza il limite in Impostazioni › Skyberga per continuare.',
  },
  bn: {
    'Live paused: {provider} stopped reporting usage':
      'Live স্থগিত: {provider} ব্যবহারের তথ্য পাঠানো বন্ধ করেছে',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'হালনাগাদ ব্যবহারের তথ্য ছাড়া খরচ সীমার নিচে রাখতে পারি না, তাই থামিয়েছি। আপনি Live চালিয়ে যেতে বা শেষ করতে পারেন।',
    'Live paused: close to the cost cap': 'Live স্থগিত: খরচের সীমার কাছাকাছি',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'পরের অংশ যেন সীমা না ছাড়ায়, তাই প্রায় {spent} / {cap} (আনুমানিক)-এ থামিয়েছি। চালিয়ে যেতে সেটিংস › Skyberga-তে সীমা বাড়ান।',
  },
  ru: {
    'Live paused: {provider} stopped reporting usage':
      'Live на паузе: {provider} перестал сообщать расход',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Без свежих данных о расходе я не могу удерживать стоимость ниже лимита, поэтому поставил паузу. Можно продолжить Live или завершить его.',
    'Live paused: close to the cost cap': 'Live на паузе: близко к лимиту расходов',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Я поставил паузу примерно на {spent} из {cap} (оценка), чтобы следующий отрезок не превысил лимит. Повысьте лимит в Настройках › Skyberga, чтобы продолжить.',
  },
  ur: {
    'Live paused: {provider} stopped reporting usage':
      'Live روک دیا گیا: {provider} نے استعمال بتانا بند کر دیا',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'تازہ استعمال کے اعداد کے بغیر میں لاگت کو حد سے نیچے نہیں رکھ سکتا، اس لیے روک دیا۔ آپ Live جاری رکھ سکتے ہیں یا ختم کر سکتے ہیں۔',
    'Live paused: close to the cost cap': 'Live روک دیا گیا: لاگت کی حد کے قریب',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'اگلا حصہ حد سے آگے نہ جائے، اس لیے تقریباً {spent} از {cap} (تخمینہ) پر روک دیا۔ جاری رکھنے کے لیے ترتیبات › Skyberga میں حد بڑھائیں۔',
  },
  gn: {
    'Live paused: {provider} stopped reporting usage':
      'Live opyta: {provider} ndohechaukavéima mba’e ojeporúva',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Ndaipóri jave papapy pyahu ojeporúva rehegua, ndaikatúi amantene hepy límite guýpe, upévare apyta. Ikatu ehupyty jey Live térã emohu’ã.',
    'Live paused: close to the cost cap': 'Live opyta: hi’aguĩma hepy límite-gui',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Apyta {spent} rupi {cap} guive (ñeha’ãmbyre), ani haguã pe pehẽ oúva ohasa límite. Emyasãi límite Ñemohenda › Skyberga-pe eguata haguã.',
  },
  de: {
    'Live paused: {provider} stopped reporting usage':
      'Live pausiert: {provider} meldet keine Nutzung mehr',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Ohne aktuelle Nutzungsdaten kann ich die Kosten nicht unter dem Limit halten, deshalb habe ich pausiert. Du kannst Live fortsetzen oder beenden.',
    'Live paused: close to the cost cap': 'Live pausiert: nahe am Kostenlimit',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Ich habe bei etwa {spent} von {cap} (Schätzung) pausiert, damit der nächste Abschnitt das Limit nicht überschreitet. Erhöhe das Limit in Einstellungen › Skyberga, um fortzufahren.',
  },
  pl: {
    'Live paused: {provider} stopped reporting usage':
      'Live wstrzymany: {provider} przestał podawać zużycie',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Bez aktualnych danych o zużyciu nie utrzymam kosztu poniżej limitu, więc wstrzymałem. Możesz kontynuować Live albo go zakończyć.',
    'Live paused: close to the cost cap': 'Live wstrzymany: blisko limitu kosztów',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Wstrzymałem przy około {spent} z {cap} (szacunek), żeby kolejny odcinek nie przekroczył limitu. Podnieś limit w Ustawieniach › Skyberga, aby kontynuować.',
  },
  uk: {
    'Live paused: {provider} stopped reporting usage':
      'Live на паузі: {provider} перестав повідомляти використання',
    'Without fresh usage numbers I cannot keep the cost under the cap, so I paused. You can continue Live or end it.':
      'Без свіжих даних про використання я не можу тримати витрати нижче ліміту, тому поставив паузу. Можна продовжити Live або завершити його.',
    'Live paused: close to the cost cap': 'Live на паузі: близько до ліміту витрат',
    'I paused at about {spent} of {cap} (estimate), so the next stretch would not go past the cap. Raise the cap in Settings › Skyberga to go on.':
      'Я поставив паузу приблизно на {spent} з {cap} (оцінка), щоб наступний відрізок не перевищив ліміт. Збільште ліміт у Налаштуваннях › Skyberga, щоб продовжити.',
  },
}
