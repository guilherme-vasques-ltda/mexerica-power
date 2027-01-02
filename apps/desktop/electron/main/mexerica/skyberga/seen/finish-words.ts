// Words of a drawn button that finish, go on or apply, and say nothing of what that does: it may close a
// purchase or send something. Found anywhere, because two buttons side by side are read as one line.
const either = (words: string) => words.normalize('NFKC').trim().replace(/\s+/gu, '|')
const WORDS = either(`
  [oо0][kк] okay done finish\\p{L}* finali[sz]\\p{L}* complete continue proceed apply
  conclu\\p{L}* continuar continuá prosseg\\p{L}* prossiga completar aplicar aplique aplicá terminar proceder
  terminer terminé continuer poursuivre appliquer
  continua procedi termina completa applica va\\sbene
  abschlie(?:ß|ss)en fertig\\p{L}* fortfahren fortsetzen weiter anwenden übernehmen
  zakończ\\p{L}* dokończ kontynuuj sfinalizuj zastosuj gotowe
  заверш\\p{L}* закончить закінчити продолжить продовжити применить застосувати готово добре
  selesai\\p{L}* lanjut\\p{L}* terapkan
  पूरा\\sकरें जारी\\sरखें लागू\\sकरें ठीक\\sहै হয়ে\\sগেছে সম্পন্ন সম্পূর্ণ\\sকরুন চালিয়ে\\sযান প্রয়োগ\\sকরুন ঠিক\\sআছে
  مکمل\\sکریں جاری\\sرکھیں لاگو\\sکریں لگائیں ٹھیک\\sہے emohu.?ã esegíkena eiporu
`)
const JOINED = either(
  '完了 完成 確定 确定 続ける 続行 继续 繼續 適用 应用 套用 완료 확정 계속 적용 เสร็จ ดำเนินการต่อ นำไปใช้ ตกลง',
)
const FINISH = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${WORDS})(?![\\p{L}\\p{M}\\p{N}])|${JOINED}`, 'u')

export const mayFinish = (text: string) => FINISH.test(text.normalize('NFKC').toLowerCase())
