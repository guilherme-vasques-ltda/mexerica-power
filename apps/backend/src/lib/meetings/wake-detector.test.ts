import { describe, expect, test } from 'bun:test'

import { MEETING_LOCALES } from './notice'
import { isBotWakeUtterance, SpeechWakeLimiter, WAKE_DETECTOR_LOCALES } from './wake-detector'

import type { MeetingLocale } from './notice'

type LocaleWakeCase = {
  positives: readonly [utterance: string, botName: string][]
  negatives: readonly [utterance: string, botName: string][]
}

const LOCALE_CASES: Record<MeetingLocale, LocaleWakeCase> = {
  en: {
    positives: [
      ['Hey Ada, can you summarize the last point?', 'Ada'],
      ['Ada, what did we decide?', 'Ada'],
      ['Excuse me Mexerica, can you check that?', 'Mexerica'],
      ['What do you think, Ada?', 'Ada'],
      ['Please recap @Mexerica when ready', 'Mexerica'],
    ],
    negatives: [
      ['We talked about Ada yesterday in the review', 'Ada'],
      ['Nothing on the radar today', 'Ada'],
      ['The metadata looks fine to ship', 'Ada'],
      ['This report was written by Ada and Maria', 'Ada'],
    ],
  },
  'pt-BR': {
    positives: [
      ['Ei Ada, qual foi o último ponto?', 'Ada'],
      ['Ada, pode resumir isso?', 'Ada'],
      ['Oi Mexerica, anota essa decisão', 'Mexerica'],
      ['Fala Berga, resume os próximos passos', 'Berga'],
      ['Por favor Ada, pode conferir?', 'Ada'],
      ['O que você acha, Ada?', 'Ada'],
    ],
    negatives: [
      ['Não tem nada pendente na estrada', 'Ada'],
      ['Cada pessoa vai revisar sua parte', 'Ada'],
      ['Ontem falamos sobre a Ada no meio da frase', 'Ada'],
      ['Esse documento foi feito por Ada ontem', 'Ada'],
      ['Vamos fechar o cronograma sexta-feira', 'Mexerica'],
    ],
  },
  es: {
    positives: [
      ['Oye Ada, ¿puedes resumir esto?', 'Ada'],
      ['Hola Mexerica, anota esa decisión', 'Mexerica'],
      ['Disculpa Berga, ¿cuál fue el acuerdo?', 'Berga'],
      ['Por favor Ada, revisa ese punto', 'Ada'],
      ['¿Qué opinas, Ada?', 'Ada'],
    ],
    negatives: [
      ['No hay nada pendiente en la entrada', 'Ada'],
      ['Ayer comentamos sobre Ada durante la llamada', 'Ada'],
      ['Cada equipo entregará su parte el viernes', 'Ada'],
    ],
  },
  fr: {
    positives: [
      ['Salut Ada, tu peux résumer ?', 'Ada'],
      ['Bonjour Mexerica, note cette décision', 'Mexerica'],
      ["Dis Ada, c'est quoi la prochaine étape ?", 'Ada'],
      ['Excuse-moi Berga, tu peux vérifier ?', 'Berga'],
      ["Qu'en penses-tu, Ada ?", 'Ada'],
    ],
    negatives: [
      ['Nous avons parlé de Ada au milieu de la réunion', 'Ada'],
      ['Le Canada a validé le projet hier', 'Ada'],
      ['On termine le planning vendredi prochain', 'Mexerica'],
    ],
  },
  id: {
    positives: [
      ['Hai Ada, tolong rangkum rapat ini', 'Ada'],
      ['Halo Mexerica, catat keputusan tadi', 'Mexerica'],
      ['Permisi Berga, apa langkah berikutnya?', 'Berga'],
      ['Tolong Ada, cek poin terakhir', 'Ada'],
      ['Bagaimana menurutmu, Ada?', 'Ada'],
    ],
    negatives: [
      ['Kemarin tidak ada waktu untuk bahas itu', 'Ada'],
      ['Kita sudah bahas pada rapat kemarin', 'Ada'],
      ['Kemarin kita bahas tentang Mexerica di tengah rapat', 'Mexerica'],
      ['Tidak ada pembaruan dari Berga hari ini', 'Berga'],
    ],
  },
  'zh-CN': {
    positives: [
      ['嗨Ada，帮我总结一下', 'Ada'],
      ['你好Mexerica，记一下这个决定', 'Mexerica'],
      ['请问Berga，下一步是什么？', 'Berga'],
      ['嗨Ada帮我总结一下', 'Ada'],
      ['你觉得呢，Ada？', 'Ada'],
      ['嗨小橘子，帮我总结一下', '小橘子'],
    ],
    negatives: [
      ['昨天我们讨论了Ada的方案', 'Ada'],
      ['Ada的方案昨天已经讨论过了', 'Ada'],
      ['这件事跟Mexerica没有关系', 'Mexerica'],
      ['昨天我们聊了Ada', 'Ada'],
    ],
  },
  'zh-TW': {
    positives: [
      ['嗨Ada，幫我總結一下', 'Ada'],
      ['請問Mexerica，下一步是什麼？', 'Mexerica'],
      ['麻煩Berga，幫我們整理重點', 'Berga'],
      ['哈囉Ada，剛才說了什麼？', 'Ada'],
      ['你覺得呢，Ada？', 'Ada'],
      ['嗨小橘子，幫我整理重點', '小橘子'],
    ],
    negatives: [
      ['昨天我們討論了Ada的提案', 'Ada'],
      ['Ada的提案下週再確認', 'Ada'],
      ['這件事跟Mexerica無關', 'Mexerica'],
      ['這個問題先留到明天討論', 'Mexerica'],
    ],
  },
  ja: {
    positives: [
      ['ねぇAda、要約してくれる？', 'Ada'],
      ['すみません、Mexericaさん、まとめてください', 'Mexerica'],
      ['Adaさん、次のステップは何ですか？', 'Ada'],
      ['Adaさんお願いします', 'Ada'],
      ['ねえメシェリカ、今の件まとめて', 'メシェリカ'],
      ['どう思いますか、Adaさん？', 'Ada'],
    ],
    negatives: [
      ['昨日Adaについて話しました', 'Ada'],
      ['Mexericaの件はまた来週確認しよう', 'Mexerica'],
      ['Adaの話はまた今度にしよう', 'Ada'],
      ['来週の予定を金曜日に確定しましょう', 'Mexerica'],
    ],
  },
  ko: {
    positives: [
      ['저기 Ada, 요약해 줄래?', 'Ada'],
      ['Ada야, 다음 단계가 뭐야?', 'Ada'],
      ['Mexerica님, 이거 정리해 주세요', 'Mexerica'],
      ['안녕하세요 Berga님, 회의 내용 요약해 주세요', 'Berga'],
      ['어떻게 생각해, Ada야?', 'Ada'],
      ['헤이 메셰리카, 정리해 줘', '메셰리카'],
    ],
    negatives: [
      ['어제 Ada에 대해 이야기했어요', 'Ada'],
      ['Mexerica의 일정은 다음 주에 확인하자', 'Mexerica'],
      ['Mexerica가 어제 보낸 자료 봤어?', 'Mexerica'],
      ['이번 주 일정은 금요일에 확정합시다', 'Mexerica'],
    ],
  },
  th: {
    positives: [
      ['เฮ้ Ada ช่วยสรุปหน่อย', 'Ada'],
      ['สวัสดี Mexerica ช่วยจดเรื่องนี้ไว้หน่อย', 'Mexerica'],
      ['นี่Mexericaช่วยสรุปให้หน่อย', 'Mexerica'],
      ['คุณAdaครับ ช่วยดูอันนี้หน่อย', 'Ada'],
      ['Adaคะ ขั้นตอนต่อไปคืออะไร', 'Ada'],
      ['คิดยังไงบ้าง Ada', 'Ada'],
    ],
    negatives: [
      ['เมื่อวานเราคุยเรื่องAdaกันไปแล้ว', 'Ada'],
      ['อันนี้ไม่เกี่ยวกับMexericaเลย', 'Mexerica'],
      ['เมื่อวานคุยเรื่องAda', 'Ada'],
      ['เดี๋ยวเราสรุปกำหนดการวันศุกร์นี้', 'Mexerica'],
    ],
  },
  'pt-PT': {
    positives: [
      ['Olá Ada, podes resumir isto?', 'Ada'],
      ['Com licença Berga, qual foi a decisão?', 'Berga'],
      ['Por favor Ada, verifica este ponto', 'Ada'],
    ],
    negatives: [
      ['Ontem falámos sobre a Ada durante a reunião', 'Ada'],
      ['Vamos fechar o plano na sexta-feira', 'Mexerica'],
    ],
  },
  'es-AR': {
    positives: [
      ['Che Ada, ¿podés resumir esto?', 'Ada'],
      ['Hola Mexerica, anotá esa decisión', 'Mexerica'],
      ['Disculpá Berga, ¿cuál fue el acuerdo?', 'Berga'],
    ],
    negatives: [
      ['Ayer hablamos de Ada durante la llamada', 'Ada'],
      ['Cerramos el cronograma el viernes', 'Mexerica'],
    ],
  },
  hi: {
    positives: [
      ['नमस्ते Ada, इसका सार बता सकते हो?', 'Ada'],
      ['Ada, अगला कदम क्या है?', 'Ada'],
    ],
    negatives: [
      ['कल बैठक में Ada के बारे में बात हुई थी', 'Ada'],
      ['हम शुक्रवार को योजना पूरी करेंगे', 'Mexerica'],
    ],
  },
  it: {
    positives: [
      ['Ciao Ada, puoi riassumere?', 'Ada'],
      ['Scusami Berga, qual è il prossimo passo?', 'Berga'],
      ['Ascoltami Ada, controlla questo punto', 'Ada'],
    ],
    negatives: [
      ['Ieri abbiamo parlato di Ada in riunione', 'Ada'],
      ['Chiudiamo il piano venerdì', 'Mexerica'],
    ],
  },
  bn: {
    positives: [
      ['হ্যালো Ada, সংক্ষেপে বলতে পারো?', 'Ada'],
      ['Ada, পরের ধাপ কী?', 'Ada'],
    ],
    negatives: [
      ['গতকাল সভায় Ada নিয়ে আলোচনা হয়েছিল', 'Ada'],
      ['শুক্রবার আমরা পরিকল্পনা চূড়ান্ত করব', 'Mexerica'],
    ],
  },
  ru: {
    positives: [
      ['Привет Ada, можешь подвести итог?', 'Ada'],
      ['Извините Berga, какой следующий шаг?', 'Berga'],
    ],
    negatives: [
      ['Вчера на встрече мы говорили про Ada целый час', 'Ada'],
      ['Мы закроем план в пятницу', 'Mexerica'],
    ],
  },
  ur: {
    positives: [
      ['السلام علیکم Ada، اس کا خلاصہ بتا سکتی ہو؟', 'Ada'],
      ['Ada، اگلا قدم کیا ہے؟', 'Ada'],
    ],
    negatives: [
      ['کل میٹنگ میں Ada کے بارے میں بات ہوئی تھی', 'Ada'],
      ['ہم جمعہ کو منصوبہ مکمل کریں گے', 'Mexerica'],
    ],
  },
  gn: {
    positives: [
      ["Mba'éichapa Ada, ikatúpa remombyky?", 'Ada'],
      ['Ada, mba’épa jajapóta tenonderã?', 'Ada'],
    ],
    negatives: [
      ['Kuehe ñañe’ẽ Ada rehegua ñembyatýpe', 'Ada'],
      ['Vierne jave ñamohu’ãta ko tembiapo', 'Mexerica'],
    ],
  },
  de: {
    positives: [
      ['Hallo Ada, kannst du das zusammenfassen?', 'Ada'],
      ['Entschuldigung Berga, was ist der nächste Schritt?', 'Berga'],
    ],
    negatives: [
      ['Gestern haben wir im Meeting über Ada gesprochen', 'Ada'],
      ['Wir schließen den Plan am Freitag ab', 'Mexerica'],
    ],
  },
  pl: {
    positives: [
      ['Cześć Ada, możesz to podsumować?', 'Ada'],
      ['Przepraszam Berga, jaki jest następny krok?', 'Berga'],
    ],
    negatives: [
      ['Wczoraj na spotkaniu rozmawialiśmy o Ada przez godzinę', 'Ada'],
      ['Zamkniemy plan w piątek', 'Mexerica'],
    ],
  },
  uk: {
    positives: [
      ['Привіт Ada, можеш підсумувати?', 'Ada'],
      ['Вибачте Berga, який наступний крок?', 'Berga'],
    ],
    negatives: [
      ['Учора на зустрічі ми говорили про Ada цілу годину', 'Ada'],
      ['Ми закриємо план у пʼятницю', 'Mexerica'],
    ],
  },
}

describe('isBotWakeUtterance (MEP-830 — all 21 Mexerica locales)', () => {
  test('covers every shipped Mexerica product locale', () => {
    expect([...WAKE_DETECTOR_LOCALES]).toEqual([...MEETING_LOCALES])
    expect(new Set(Object.keys(LOCALE_CASES))).toEqual(new Set(MEETING_LOCALES))
  })

  for (const locale of MEETING_LOCALES) {
    test(`[${locale}] wakes on explicit calls and ignores false triggers`, () => {
      const { positives, negatives } = LOCALE_CASES[locale]

      for (const [utterance, botName] of positives) {
        expect(isBotWakeUtterance(utterance, botName)).toBe(true)
      }
      for (const [utterance, botName] of negatives) {
        expect(isBotWakeUtterance(utterance, botName)).toBe(false)
      }
    })
  }

  test('tolerates 1-character STT mishearings for longer bot names (>= 5 chars)', () => {
    expect(isBotWakeUtterance('Ei Mexerika, confirma pra gente', 'Mexerica')).toBe(true)
    expect(isBotWakeUtterance('Hola Mexerika, anota esto', 'Mexerica')).toBe(true)
    expect(isBotWakeUtterance('Salut Mexerika, résume ça', 'Mexerica')).toBe(true)
    expect(isBotWakeUtterance('Bérga, pode verificar isso?', 'Berga')).toBe(true)
  })
})

describe('SpeechWakeLimiter (MEP-830 + MEP-832 anti-echo)', () => {
  test('enforces 1-at-a-time wake and minimum cooldown between speech wakes', () => {
    const limiter = new SpeechWakeLimiter(15_000)
    const t0 = 1_000_000

    expect(limiter.tryAcquire('bot-1', t0)).toBe(true)
    expect(limiter.tryAcquire('bot-1', t0 + 1_000)).toBe(false)
    limiter.release('bot-1')

    expect(limiter.tryAcquire('bot-1', t0 + 10_000)).toBe(false)
    expect(limiter.tryAcquire('bot-1', t0 + 16_000)).toBe(true)
    limiter.release('bot-1')
  })

  test('blocks wakes during playback echo suppression window', () => {
    const limiter = new SpeechWakeLimiter(1_000)
    const t0 = 2_000_000

    limiter.suppressPlayback('bot-1', 8_000, t0)
    expect(limiter.isSuppressed('bot-1', t0 + 3_000)).toBe(true)
    expect(limiter.tryAcquire('bot-1', t0 + 3_000)).toBe(false)
    expect(limiter.isSuppressed('bot-1', t0 + 9_000)).toBe(false)
    expect(limiter.tryAcquire('bot-1', t0 + 9_000)).toBe(true)
  })
})
