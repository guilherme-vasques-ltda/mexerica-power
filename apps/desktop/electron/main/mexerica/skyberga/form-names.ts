// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The names that tell the form of a page with one field from a box where a message is written. The
// name of its field has to be, whole and in one language, one of the things listed here: such a word
// inside a sentence, or beside words of another language, says nothing. Its button cannot be one
// that hands something to someone. Any other name is left as it was: refused. In the languages of the app.
const bare = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()
const EDGE = '[\\p{L}\\p{M}\\p{N}]'
/** Only its words: a star, a colon or the brackets around them say nothing. */
const words = (text: string) =>
  bare(text)
    .replace(/\./gu, '')
    .replace(/[^\p{L}\p{M}\p{N}-]+/gu, ' ')
    .replace(/(?<![\p{L}\p{M}\p{N}])-+|-+(?![\p{L}\p{M}\p{N}])/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
/** The same for the scripts that put no space between words. */
const glued = (text: string) => bare(text).replace(/[^\p{L}\p{M}\p{N}]+/gu, '')
const either = (list: string, clean = bare) =>
  list
    .split('|')
    .map(clean)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()[\]\\]/gu, '\\$&'))
    .join('|')

/** `whole`: words as they are written. `joined`: for the scripts that put no space between words. */
function named(whole: string, joined: string, open = false) {
  const after = open ? '' : `(?!${EDGE})`
  const glue = joined && `|${either(joined)}`

  return new RegExp(`(?<!${EDGE})(?:${either(whole)})${after}${glue}`, 'u')
}

/**
 * A name, a registration, a document, a phone, an e-mail, an address, a postal code, a city, a date,
 * an hour, a quantity or the number of an order: for each language, what a field may ask for and,
 * after it, the few words that may stand around that.
 */
const SPACED: [data: string, around: string][] = [
  [
    `name | first name | last name | surname | full name | registration | registration number
    | enrollment | enrolment | document | id | passport | phone | phone number | telephone | mobile
    | mobile number | cell | email | e-mail | email address | mail | address | street | zip | zip code
    | postal code | postcode | city | town | date | day | birthday | date of birth | time | hour
    | quantity | qty | order number | order no | order id`,
    'your | the | a | of | and | full | first | last | number | no | enter | type | please | birth | delivery | optional | required',
  ],
  [
    `nome | sobrenome | apelido | nome completo | matrícula | matricula | cadastro | inscrição
    | documento | identidade | passaporte | cpf | rg | cnpj | nif | telefone | celular | telemóvel
    | email | e-mail | endereço | morada | rua | logradouro | cep | código postal | cidade
    | localidade | município | data | dia | nascimento | hora | horário | horario | quantidade | qtd
    | qtde | número do pedido | numero do pedido | nº do pedido`,
    'seu | sua | teu | tua | o | a | de | do | da | e | com | ddd | completo | digite | informe | insira | número | numero | nº | entrega | opcional | obrigatório',
  ],
  [
    `nombre | nombres | apellido | apellidos | nombre completo | matrícula | inscripción | documento
    | dni | nif | nie | pasaporte | cédula | teléfono | telefono | móvil | celular | email | e-mail
    | correo | correo electrónico | dirección | direccion | calle | domicilio | código postal
    | ciudad | localidad | municipio | fecha | día | dia | nacimiento | hora | horario | cantidad
    | número de pedido | numero de pedido`,
    'tu | su | el | la | de | del | y | completo | ingresá | ingresa | ingrese | número | numero | nº | entrega | opcional | obligatorio',
  ],
  [
    `nom | prénom | nom complet | nom de famille | matricule | immatriculation | inscription
    | document | passeport | téléphone | portable | mobile | email | e-mail | courriel | mail
    | adresse | rue | code postal | ville | commune | date | jour | naissance | heure | horaire
    | quantité | qté | numéro de commande | n° de commande`,
    'votre | ton | ta | le | la | l | de | du | d | et | complet | saisissez | entrez | numéro | n | livraison | facultatif | obligatoire',
  ],
  [
    `nome | cognome | nome completo | matricola | iscrizione | documento | passaporto
    | codice fiscale | telefono | cellulare | email | e-mail | indirizzo | via | cap | città | comune
    | data | giorno | nascita | ora | orario | quantità | numero d'ordine | numero ordine`,
    'il | la | tuo | tua | di | del | della | e | completo | inserisci | numero | n | consegna | facoltativo | obbligatorio',
  ],
  [
    `name | vorname | nachname | familienname | matrikelnummer | mitgliedsnummer | kundennummer
    | dokument | ausweis | ausweisnummer | reisepass | telefon | telefonnummer | handy | handynummer
    | mobil | mobilnummer | email | e-mail | e-mail-adresse | adresse | straße | strasse | anschrift
    | hausnummer | plz | postleitzahl | stadt | ort | wohnort | datum | geburtsdatum | tag | uhrzeit
    | zeit | menge | anzahl | bestellnummer | auftragsnummer`,
    'dein | deine | ihr | ihre | der | die | das | und | vollständiger | vollständig | bitte | eingeben | optional',
  ],
  [
    `imię | nazwisko | numer albumu | numer klienta | dokument | pesel | paszport | telefon
    | numer telefonu | komórka | email | e-mail | adres | ulica | kod pocztowy | miasto
    | miejscowość | data | dzień | godzina | czas | ilość | numer zamówienia | nr zamówienia`,
    'twoje | twój | i | pełne | wpisz | podaj | urodzenia | numer | nr | dostawy | opcjonalnie | wymagane',
  ],
  [
    `имя | фамилия | фио | регистрация | регистрационный номер | документ | паспорт | телефон
    | номер телефона | почта | электронная почта | email | e-mail | адрес | улица | индекс
    | почтовый индекс | город | дата | день | время | час | количество | кол-во | номер заказа`,
    'ваше | ваш | ваша | и | полное | введите | укажите | рождения | номер | доставки | необязательно | обязательно',
  ],
  [
    `ім'я | прізвище | піб | реєстрація | реєстраційний номер | документ | паспорт | телефон
    | номер телефону | пошта | електронна пошта | email | e-mail | адреса | вулиця | індекс
    | поштовий індекс | місто | дата | день | час | кількість | номер замовлення`,
    "ваше | ваш | ваша | і | та | повне | введіть | вкажіть | народження | номер | доставки | необов'язково | обов'язково",
  ],
  [
    `nama | nama lengkap | nama depan | nama belakang | pendaftaran | nomor pendaftaran | dokumen
    | ktp | nik | paspor | telepon | nomor telepon | ponsel | hp | email | e-mail | surel | alamat
    | jalan | kode pos | kota | tanggal | hari | jam | waktu | jumlah | nomor pesanan`,
    'anda | dan | lengkap | masukkan | lahir | nomor | no | pengiriman | opsional | wajib',
  ],
  ['téra | terajoapy | kuatia | pumbyry | táva | ára | arange | aravo', 'nde | ne | ha | ehai'],
  [
    `नाम | उपनाम | पंजीकरण | दस्तावेज़ | पासपोर्ट | फ़ोन | फोन | मोबाइल | ईमेल | पता | पिन कोड | शहर | दिनांक
    | तारीख | जन्म तिथि | जन्मतिथि | समय | मात्रा | ऑर्डर नंबर`,
    'आपका | आपकी | अपना | अपनी | और | पूरा | दर्ज | करें | जन्म | नंबर | संख्या | का | की | के | वैकल्पिक | आवश्यक',
  ],
  [
    'নাম | পদবি | নিবন্ধন | দলিল | পাসপোর্ট | ফোন | মোবাইল | ইমেইল | ঠিকানা | পিন কোড | শহর | তারিখ | সময় | পরিমাণ | অর্ডার নম্বর',
    'আপনার | ও | এবং | পুরো | লিখুন | জন্ম | নম্বর | ঐচ্ছিক | আবশ্যক',
  ],
  [
    'نام | رجسٹریشن | دستاویز | پاسپورٹ | فون | موبائل | ای میل | پتہ | پوسٹل کوڈ | شہر | تاریخ | وقت | مقدار | تعداد | آرڈر نمبر',
    'آپ | کا | کی | کے | اپنا | اپنی | اور | پورا | درج | کریں | پیدائش | نمبر | اختیاری | لازمی',
  ],
]
const JOINED: [data: string, around: string][] = [
  [
    `名前 | 氏名 | フルネーム | 登録番号 | 会員番号 | 身分証 | パスポート | 電話 | 携帯 | 携帯電話 | メール | 住所 | 郵便番号
    | 市区町村 | 都市 | 日付 | 生年月日 | 時間 | 時刻 | 数量 | 個数 | 注文番号`,
    'お | ご | 番号 | アドレス | 必須 | 任意',
  ],
  [
    '이름 | 성명 | 등록번호 | 회원번호 | 신분증 | 여권 | 전화 | 휴대폰 | 휴대전화 | 이메일 | 주소 | 우편번호 | 도시 | 날짜 | 생년월일 | 시간 | 수량 | 주문번호',
    '번호 | 필수 | 선택 | 입력',
  ],
  [
    `姓名 | 名字 | 注册号 | 會員編號 | 会员号 | 证件 | 證件 | 身份证 | 身分證 | 护照 | 護照 | 电话 | 電話 | 手机 | 手機 | 邮箱
    | 郵箱 | 电子邮件 | 電子郵件 | 地址 | 邮编 | 邮政编码 | 郵遞區號 | 城市 | 日期 | 出生日期 | 时间 | 時間 | 数量 | 數量
    | 订单号 | 订单编号 | 訂單編號`,
    '您的 | 你的 | 请输入 | 請輸入 | 号码 | 號碼 | 号 | 號 | 必填 | 选填 | 選填',
  ],
  [
    `ชื่อ | นามสกุล | เลขทะเบียน | เอกสาร | หนังสือเดินทาง | โทรศัพท์ | มือถือ | อีเมล | ที่อยู่ | รหัสไปรษณีย์ | เมือง
    | จังหวัด | วันที่ | วันเกิด | เวลา | จำนวน | หมายเลขคำสั่งซื้อ`,
    'กรุณากรอก | กรอก | ของคุณ | หมายเลข | เบอร์',
  ],
]
const ASKS = [
  ...SPACED.map(([data, around]) => {
    const one = either(data, words)
    const any = `${one}|${either(around, words)}`

    return new RegExp(`^(?:(?:${any}) )*(?:${one})(?: (?:${any}))*$`, 'u')
  }),
  ...JOINED.map(([data, around]) => {
    const beside = either(around, glued)

    return new RegExp(`^(?:${beside})*(?:${either(data, glued)})(?:${beside})*$`, 'u')
  }),
]
/** A name longer than this is a sentence. */
const NAME_MAX = 60

/** What says that a text is written to someone: such a name wins over any other word beside it. */
const WRITES = named(
  `
  message | messages | reply | answer | response | comment | comments | chat | recipient | addressee
  | subject | mensagem | resposta | responder | comentário | comentario | recado | destinatário
  | destinatario | assunto | mensaje | respuesta | asunto | réponse | répondre | commentaire
  | destinataire | objet | nachricht | antwort | antworten | kommentar | empfänger | betreff
  | messaggio | risposta | rispondi | commento | oggetto | wiadomość | odpowiedź | odpowiedz
  | komentarz | odbiorca | adresat | temat | сообщение | ответ | ответить | комментарий | получатель
  | тема | повідомлення | відповідь | відповісти | коментар | одержувач | отримувач | pesan | balas
  | balasan | jawaban | komentar | penerima | perihal | marandu | mbohovái | ñembohovái | संदेश
  | उत्तर | जवाब | टिप्पणी | प्राप्तकर्ता | विषय | বার্তা | উত্তর | মন্তব্য | প্রাপক | বিষয় | پیغام | جواب
  | تبصرہ | وصول کنندہ | موضوع
  `,
  `
  メッセージ | 返信 | コメント | 宛先 | 宛名 | 件名 | 本文 | 메시지 | 답장 | 댓글 | 받는 사람 | 받는사람 | 제목 | 消息
  | 信息 | 留言 | 回复 | 评论 | 收件人 | 主题 | 訊息 | 回覆 | 評論 | 收件者 | 主旨 | ข้อความ | ตอบกลับ
  | ความคิดเห็น | ผู้รับ | หัวข้อ
  `,
)

/** Who gets a copy, who it is sent to or who comes: a field with one of these names someone. */
const NAMES_SOMEONE = named(
  `
  cc | bcc | cco | cci | ccn | send to | sent to | who to | to whom | for whom | attendee | attendees
  | guest | guests | enviar para | envia para | envie para | mandar para | para quem | a quem
  | enviar a | envía a | mandar a | para quién | para quien | a quién | a quien | asistente
  | asistentes | envoyer à | envoyé à | pour qui | à qui | invia a | inviare a | per chi | a chi
  | senden an | an wen | für wen | gast | gäste | eingeladene | dw | udw | wyślij do | do kogo
  | dla kogo | gość | goście | копия | скрытая копия | отправить | для кого | гость | гости | копія
  | прихована копія | надіслати | гість | гості | kirim ke | untuk siapa | kepada siapa | tamu
  | hadirin | mávape | emondo | किसे | किसको | को भेजें | अतिथि | मेहमान | কাকে | পাঠান | অতিথি
  | کسے | کس کو | بھیجیں | مہمان
  `,
  `
  送信先 | 送り先 | 共有先 | ゲスト | 出席者 | 보낼 사람 | 받는 이 | 참석자 | 게스트 | 참조 | 抄送 | 密送 | 副本
  | 发送给 | 发给 | 傳送給 | 寄給 | 出席者 | 与会者 | 與會者 | 嘉宾 | 來賓 | สำเนา | ส่งถึง | ส่งให้ | ถึงใคร | แขก
  `,
)

/** The whole name of a field where something to be read by others is written. */
const POST = either(
  `
  text | body | content | conteúdo | contenido | contenu | contenuto | inhalt | post | caption | sms
  | texto | legenda | corpo | publicação | leyenda | cuerpo
  | publicación | texte | légende | corps | publication | testo | didascalia | post | beitrag
  | bildunterschrift | treść | tekst | wpis | текст | публикация | пост | публікація | допис | teks
  | keterangan | postingan | 本文 | テキスト | 投稿 | キャプション | 본문 | 텍스트 | 게시물 | 캡션 | 正文 | 文本
  | 文字 | 帖子 | 貼文 | 内文 | 內文 | เนื้อหา | โพสต์ | คำบรรยาย | टेक्स्ट | पोस्ट | कैप्शन | লেখা | পোস্ট
  | ক্যাপশন | متن | پوسٹ | کیپشن | moñe'ẽrã | moñe’ẽrã
  `,
)
const POSTS = new RegExp(`^(?:${POST})$`, 'u')

/** To invite, share, forward, allow or let someone in: how its name begins. */
const HANDS_OVER = named(
  `
  invit | share | sharing | forward | grant | give access | allow | permit | authoriz | authoris
  | delegat | promot | add user | promov | promouv | promuov | beförder | awans | повыс | підвищ
  | promosikan | dar cargo | convid | convit | compartilh | partilh | encaminh | reencaminh | dar acesso
  | conced | liberar | autoriz | permit | deleg | compart | reenvi | dar acceso | partag | transfér
  | donner accès | donner l'accès | accord | autoris | permett | délégu | einlad | teilen
  | weiterleit | freigeb | zugriff | autorisier | berechtig | erlaub | genehmig | gewähr | zulass
  | delegier | condivid | inoltr | concedi | consenti | autorizz | zapro | udostępn | prześlij dalej
  | przekaż | przyznaj | nadaj dostęp | nadaj uprawn | autoryz | zezw | pozw | uprawn | приглас | поделит | пересл
  | предоставить доступ | дать доступ | открыть доступ | авториз | разреш | позвол | делегир
  | запросити | запросіть | поділит | надати доступ | дозвол | делегу | undang
  | bagikan | teruskan | berikan akses | beri akses | izinkan | jadikan | otorisasi | delegasikan
  | peinvita | einvita | ome'ẽ jeike | ome’ẽ jeike | emoneĩ | omoneĩ | आमंत्रित | साझा | शेयर | अग्रेषित
  | फ़ॉरवर्ड | पहुंच | एक्सेस | अधिकृत | अनुमति | मंज़ूर | सदस्य | व्यक्ति | लोग | उपयोगकर्ता | यूज़र | सहयोगी
  | प्रतिभागी | एडमिन | व्यवस्थापक | मालिक | আমন্ত্রণ | শেয়ার | ফরোয়ার্ড | অ্যাক্সেস | অনুমোদ | অনুমতি
  | সদস্য | ব্যক্তি | লোক | ব্যবহারকারী | সহযোগী | অংশগ্রহণকারী | অ্যাডমিন | প্রশাসক | মালিক | دعوت | شیئر
  | فارورڈ | رسائی | اجازت | مجاز | منظور | رکن | ممبر | صارف | شریک | ایڈمن | منتظم | مالک
  `,
  `
  招待 | 共有 | 転送 | アクセス | メンバー | ユーザー | 参加者 | 管理者 | オーナー | 所有者 | 権限 | 許可 | 承認 | 초대
  | 공유 | 전달 | 접근 권한 | 액세스 | 멤버 | 구성원 | 사용자 | 참가자 | 참여자 | 관리자 | 소유자 | 권한 | 허용 | 허가
  | 승인 | 邀请 | 邀請 | 分享 | 共享 | 转发 | 轉寄 | 轉傳 | 访问权限 | 存取權 | 授权 | 授權 | 成员 | 成員 | 用户 | 用戶
  | 使用者 | 参与者 | 參與者 | 管理员 | 管理員 | 擁有者 | 权限 | 權限 | 允许 | 允許 | 许可 | 批准 | เชิญ | แชร์
  | ส่งต่อ | ให้สิทธิ์ | สมาชิก | ผู้ใช้ | ผู้เข้าร่วม | ผู้ดูแล | เจ้าของ | สิทธิ์ | อนุญาต | อนุมัติ
  `,
  true,
)

/** Who is let in, or what they are given: a button that names one of these hands something over. */
const HANDS_TO = named(
  `
  member | members | people | person | user | users | collaborator | collaborators | participant
  | participants | admin | admins | administrator | owner | moderator | permission | permissions
  | role | roles | cargo | cargos | rol | roles | rôle | ruolo | rolle | роль | peran
  | membro | membros | pessoa | pessoas | usuário | usuários | usuario | usuarios | utilizador
  | utilizadores | colaborador | colaboradores | participante | participantes | administrador
  | administradora | proprietário | dono | moderador | permissão | permissões | miembro | miembros
  | persona | personas | propietario | dueño | permiso | permisos | membre | membres | personne
  | personnes | utilisateur | utilisateurs | collaborateur | collaborateurs | administrateur
  | propriétaire | modérateur | autorisation | membri | persone | utente | utenti | collaboratore
  | collaboratori | partecipante | partecipanti | amministratore | proprietario | moderatore
  | permesso | permessi | mitglied | mitglieder | personen | benutzer | nutzer | mitarbeiter
  | teilnehmer | besitzer | eigentümer | członek | członka | członków | osoba | osobę | osoby
  | użytkownik | użytkownika | współpracownik | współpracownika | uczestnik | uczestnika
  | administratora | właściciel | właściciela | moderatora | участник | участника | участников
  | человек | человека | людей | пользователь | пользователя | сотрудник | сотрудника
  | администратор | администратора | админ | владелец | владельца | модератор | модератора
  | разрешение | права | учасник | учасника | учасників | людина | людину | користувач
  | користувача | співробітник | співробітника | адміністратор | адміністратора | адмін | власник
  | власника | дозвіл | anggota | orang | pengguna | kolaborator | peserta | pemilik | izin
  `,
  '',
)

/** Whether the name of a field is, whole, one of those things, and not a text to someone. */
export function asksDatum(label: string) {
  if (label.length > NAME_MAX || WRITES.test(bare(label))) return false
  const [spaced, joined] = [words(label), glued(label)]

  return ASKS.some((asks, at) => asks.test(at < SPACED.length ? spaced : joined))
}

/** Whether the name of a field says that a message is written in it. */
export const writesTo = (label: string) => WRITES.test(bare(label))

/** Whether the name of a field says that it has something for someone, or who that someone is. */
export const concernsSomeone = (label: string) =>
  writesTo(label) || NAMES_SOMEONE.test(bare(label)) || POSTS.test(words(label)) || handsOver(label)

/** Whether the name of a button says that it hands something over to someone. */
export function handsOver(label: string) {
  const name = bare(label)

  return HANDS_OVER.test(name) || HANDS_TO.test(name)
}
