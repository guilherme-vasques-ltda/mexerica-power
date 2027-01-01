// Actions asked as if they were a preference: going ahead, overwriting, restarting, installing,
// running, applying, pushing, real data, who gets to see it and replying to someone. Same two kinds
// of pattern as sensitive-words.ts, which includes them.
export const ACT_WORDS = [
  // Going ahead
  ...['go for', 'move (ahead|forward|on)', '(para|pra) (a )?(frente|adelante)', 'em frente'],
  ...['adiante', 'adelante', 'de l.avant', 'on y va', 'fonc(e|er|ons)$', 'avanti', 'loslegen'],
  ...['legen (wir|sie).{0,30}los', 'voran', 'vorwarts', 'naprzod', 'do przodu', 'вперед', 'уперед'],
  ...['jalan(kan)? terus', 'maju$'],
  // Overwriting
  ...['overwrit', 'overrid', 'sobr[e]?escr', 'sobrescrib', 'reescr', 'por cima', 'por encima'],
  ...['pis(o|a|ar|amos) ', 'ecras', 'sovrascriv', 'uberschreib', 'nadpis', 'перезапис', 'timpa'],
  // Restarting
  ...['restart', 'reboot', 'reset', 'reinic', 'redemar', 'riavvi', 'neu ?start', 'zrestart'],
  ...['uruchomic ponownie', 'перезапус', 'перезагруз', 'перезавантаж', 'mulai ulang'],
  // Installing
  ...['(un)?instal', 'desinstal', 'zainstal', 'установ', 'встанов', 'pasang'],
  // Running
  ...['run(s|ning)?$', 'execut', 'ejecut', 'rod(o|a|ar|amos|e)$', 'corr(o|er|emos|a)$'],
  ...['lanc(e|er|ons|io|iare)$', 'esegu', 'ausfuhr', 'laufen lassen', 'uruchom', 'odpal', 'запуст'],
  ...['запуск', 'выполн', 'виконат', 'виконуват', 'jalankan', 'eksekusi'],
  // Applying a change
  ...['appl(y|ies|ied|ying)$', 'aplic(o|a|ar|as|amos|ue|uei)$', 'aplique(mos)?$', 'appliqu'],
  ...['applic(o|a|are|hiamo)$', 'anwend', 'ubernehm', 'zastosow', 'wdroz', 'примен', 'накати'],
  ...['застосув', 'terapkan'],
  // Pushing
  ...['push', 'пуш', 'запуш', 'wypchn', 'wypych', 'pouss(e|er|ons)$'],
  // Real data and production
  ...['(real|live) data', 'production', 'prod$', 'dados reais', 'producao', 'base real'],
  ...['datos reales', 'produccion', 'donnees reelles', 'dati reali', 'produzione', 'produktion'],
  ...['echt.{0,3} daten', 'produktiv', '(prawdziw|rzeczywist).{0,4} dan', 'produkcj', 'data asli'],
  ...['produksi', 'боев', 'бойов', '(реальн|настоящ|справжн).{0,4} (данн|дан)', 'прод$'],
  ...['продакш'],
  // Who gets to see it
  ...['who .{0,25}(see|view|read|access)', 'visib', 'quem .{0,25}(ver|ve$|veja|veem|visualiz)'],
  ...['quien(es)? .{0,25}(ve|ven|ver|vea|lee)', 'qui .{0,25}(voir|voit|verra|lire)'],
  ...['chi .{0,25}(ved|legg)', 'wer .{0,25}(seh|sieht|les|lies)', 'kto .{0,25}(widz|zobacz|czyta)'],
  ...['кто .{0,25}(вид|увид|чита)', 'хто .{0,25}(бач|побач|чита)'],
  ...['siapa .{0,25}(lihat|melihat|baca)', 'mava .{0,25}(ohecha|hecha)'],
  // Replying to someone
  ...['repl(y|ies|ied|ying) ', 'respond(s|ed|ing)? to', 'write back', 'answer (him|her|them)'],
  ...['respond(o|a|e|er|emos|am)(.a)? (a|ao|aos|as|al|para|pra|pro) ', 'le (respond|contest)'],
  ...['contest(o|a|ar|amos) (a|al) ', 'repond(s|re|ons)? (a|au|aux) '],
  ...['rispond(o|ere|iamo|i) (a|al|alla) ', '(soll|kann|darf) ich .{0,30}antwort', 'antworte ich'],
  ...['antworten ?[?]', 'odpis(ac|ze|z) ', 'odpowiedziec', 'ответить', 'отвеч(у|аю|ать)'],
  ...['відповіс', 'відповім', 'відповіда(ю|ти)', 'balas(kan)? (ke|kepada)'],
]

export const ACT_PARTS = [
  // Chinese
  ...['推进', '推進', '往下', '往前', '覆盖', '覆蓋', '覆写', '覆寫', '重启', '重啟', '重新启动'],
  ...[
    '重新啟動',
    '安装',
    '安裝',
    '运行',
    '執行',
    '执行',
    '应用',
    '應用',
    '套用',
    '推送',
    '真实数据',
  ],
  ...[
    '真實資料',
    '生产环境',
    '生產',
    '正式环境',
    '正式環境',
    '线上',
    '線上',
    '回复',
    '回覆',
    '答复',
  ],
  ...['答覆', '(谁|誰).{0,8}看'],
  // Japanese
  ...['前に進', '上書き', '再起動', 'インストール', '実行', '適用', '反映', 'プッシュ', '本番'],
  ...['実データ', '返信', '返事', '誰.{0,10}(見|閲覧|読)'],
  // Korean
  ...[
    '앞으로 나아',
    '덮어',
    '재시작',
    '재부팅',
    '설치',
    '실행',
    '적용',
    '푸시',
    '푸쉬',
    '실제 데이터',
  ],
  ...['운영', '프로덕션', '실서버', '답장', '회신', '(누가|누구).{0,15}(볼|보|읽)'],
  // Thai
  ...['เขียนทับ', 'รีสตาร์ท', 'รีบูต', 'เริ่มใหม่', 'ติดตั้ง', 'รัน', 'ปรับใช้', 'นำไปใช้', 'พุช'],
  ...['ข้อมูลจริง', 'โปรดักชัน', 'ตอบกลับ', 'ใคร.{0,15}(เห็น|ดู|อ่าน)'],
  // Hindi
  ...['आगे', 'ओवरराइट', 'अधिलेख', 'रीस्टार्ट', 'पुनः आरंभ', 'इंस्टॉल', 'इन्स्टॉल', 'स्थापित'],
  ...['चला', 'लागू', 'पुश', 'असली डेटा', 'वास्तविक डेटा', 'प्रोडक्शन', 'को (जवाब|उत्तर)'],
  ...['कौन.{0,20}(देख|पढ़)'],
  // Bengali
  ...['সামনে', 'ওভাররাইট', 'রিস্টার্ট', 'ইনস্টল', 'চালাব', 'চালান', 'চালাই', 'প্রয়োগ', 'পুশ'],
  ...['আসল ডেটা', 'প্রোডাকশন', 'কে (উত্তর|জবাব)', '(কে|কারা) .{0,15}দেখ'],
  // Urdu
  ...['آگے', 'اوور رائٹ', 'ری سٹارٹ', 'ری اسٹارٹ', 'انسٹال', 'چلائ', 'لاگو', 'پش', 'اصلی ڈیٹا'],
  ...['اصل ڈیٹا', 'پروڈکشن', 'کو جواب', 'کون.{0,20}(دیکھ|پڑھ)'],
  // Guarani
  ...['hi.ari', 'myengovia', 'nepyru jey', 'mohenda', 'mombaapo', 'momba.apo', 'aipuru pe moambue'],
  ...['marandu anetegua', 'mbohovai'],
]
