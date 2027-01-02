// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The names that tell the form of a page with one field from a box where a message is written. Its
// field has to ask for one of the things listed here, and its button cannot be one that hands
// something to someone. Any other name is left as it was: refused. In the languages of the app.
const bare = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim()
const either = (list: string) =>
  bare(list)
    .split(/ ?\| ?/u)
    .map((word) => word.replace(/[.*+?^${}()[\]\\]/gu, '\\$&'))
    .join('|')
const EDGE = '[\\p{L}\\p{M}\\p{N}]'

/** `whole`: words as they are written. `joined`: for the scripts that put no space between words. */
function named(whole: string, joined: string, open = false) {
  const after = open ? '' : `(?!${EDGE})`

  return new RegExp(`(?<!${EDGE})(?:${either(whole)})${after}|${either(joined)}`, 'u')
}

/**
 * A name, a registration, a document, a phone, an e-mail, an address, a postal code, a city, a date,
 * an hour, a quantity or the number of an order.
 */
const ASKS = named(
  `
  name | first name | last name | surname | full name | nome | sobrenome | apelido | nome completo
  | nombre | nombres | apellido | apellidos | nom | prénom | vorname | nachname | familienname | cognome
  | imię | nazwisko | имя | фамилия | ім'я | ім’я | прізвище | nama | téra | terajoapy | नाम | उपनाम
  | নাম | পদবি | نام
  | registration | enrollment | enrolment | matrícula | matricula | cadastro | inscrição | inscripción
  | matricule | immatriculation | matrikelnummer | mitgliedsnummer | kundennummer | matricola
  | numer albumu | numer klienta | регистрация | реєстрація | pendaftaran | पंजीकरण | নিবন্ধন | رجسٹریشن
  | document | id | passport | documento | identidade | passaporte | cpf | rg | cnpj | dni | nif | nie
  | pasaporte | cédula | passeport | ausweis | ausweisnummer | reisepass | passaporto | codice fiscale
  | dokument | pesel | paszport | документ | паспорт | dokumen | ktp | paspor | kuatia | दस्तावेज़
  | पासपोर्ट | দলিল | পাসপোর্ট | دستاویز | پاسپورٹ
  | phone | telephone | mobile | cell | telefone | celular | telemóvel | teléfono | móvil | téléphone
  | portable | telefon | telefonnummer | handy | handynummer | mobil | telefono | cellulare | komórka
  | телефон | ponsel | telepon | pumbyry | फ़ोन | फोन | मोबाइल | ফোন | মোবাইল | فون | موبائل
  | email | e-mail | mail | correo | correo electrónico | courriel | почта | пошта | surel | ईमेल
  | ইমেইল | ای میل
  | address | street | endereço | morada | rua | logradouro | dirección | calle | domicilio | adresse
  | rue | straße | strasse | anschrift | hausnummer | indirizzo | adres | ulica | адрес | улица
  | адреса | вулиця | alamat | jalan | पता | ঠিকানা | پتہ
  | zip | zip code | postal code | postcode | cep | código postal | code postal | plz | postleitzahl
  | cap | kod pocztowy | индекс | індекс | kode pos | पिन कोड | পিন কোড | پوسٹل کوڈ
  | city | town | cidade | localidade | município | ciudad | localidad | municipio | ville | commune
  | stadt | ort | wohnort | città | comune | miasto | miejscowość | город | місто | kota | táva | शहर
  | শহর | شہر
  | date | day | birthday | data | dia | nascimento | fecha | día | jour | datum | geburtsdatum | tag
  | giorno | dzień | дата | день | tanggal | hari | ára | arange | दिनांक | तारीख | তারিখ | تاریخ
  | time | hour | hora | horário | horario | heure | horaire | uhrzeit | zeit | ora | orario
  | godzina | czas | время | час | jam | waktu | aravo | समय | সময় | وقت
  | quantity | qty | quantidade | qtd | qtde | cantidad | quantité | qté | menge | anzahl | quantità
  | ilość | количество | кол-во | кількість | jumlah | मात्रा | পরিমাণ | مقدار | تعداد
  | order number | order no | order id | número do pedido | numero do pedido | nº do pedido
  | n.º do pedido | número de pedido | numéro de commande | n° de commande | bestellnummer
  | auftragsnummer | numero d'ordine | numero ordine | numer zamówienia | nr zamówienia
  | номер заказа | номер замовлення | nomor pesanan | ऑर्डर नंबर | অর্ডার নম্বর | آرڈر نمبر
  `,
  `
  名前 | 氏名 | 姓名 | 名字 | 이름 | 성명 | ชื่อ | นามสกุล | 登録番号 | 会員番号 | 등록번호 | 회원번호 | 注册号 | 會員編號
  | 会员号 | เลขทะเบียน | 身分証 | パスポート | 신분증 | 여권 | 证件 | 證件 | 身份证 | 身分證 | 护照 | 護照 | เอกสาร
  | หนังสือเดินทาง | 電話 | 携帯 | 전화 | 휴대폰 | 电话 | 手机 | 手機 | โทรศัพท์ | มือถือ | メール | 이메일 | 邮箱 | 郵箱
  | 电子邮件 | 電子郵件 | อีเมล | 住所 | 주소 | 地址 | ที่อยู่ | 郵便番号 | 우편번호 | 邮编 | 邮政编码 | 郵遞區號
  | รหัสไปรษณีย์ | 市区町村 | 都市 | 도시 | 城市 | เมือง | จังหวัด | 日付 | 날짜 | 日期 | วันที่ | 時間 | 時刻 | 시간
  | 时间 | เวลา | 数量 | 個数 | 수량 | 數量 | จำนวน | 注文番号 | 주문번호 | 주문 번호 | 订单号 | 订单编号 | 訂單編號
  | หมายเลขคำสั่งซื้อ
  `,
)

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

/** To invite, share, forward or let someone in: how its name begins. */
const HANDS_OVER = named(
  `
  invit | share | sharing | forward | grant access | give access | allow access | add member
  | add user | convid | convit | compartilh | partilh | encaminh | reencaminh | dar acesso
  | conceder acesso | liberar acesso | compart | reenvi | dar acceso | conceder acceso | partag
  | transfér | donner accès | donner l'accès | accorder l'accès | accorder l’accès
  | einlad | teilen | weiterleit | freigeb | zugriff | condivid | inoltr | concedi | consenti
  | zapro | udostępn | prześlij dalej | przekaż | przyznaj dostęp | nadaj dostęp | приглас
  | поделит | пересл | предоставить доступ | дать доступ | открыть доступ | запросити | запросіть | поділит
  | надати доступ | undang | bagikan | teruskan | berikan akses | beri akses | peinvita | einvita
  | ome'ẽ jeike | ome’ẽ jeike | आमंत्रित | साझा | शेयर | अग्रेषित | फ़ॉरवर्ड | पहुंच | एक्सेस | আমন্ত্রণ
  | শেয়ার | ফরোয়ার্ড | অ্যাক্সেস | دعوت | شیئر | فارورڈ | رسائی
  `,
  `
  招待 | 共有 | 転送 | アクセス | 초대 | 공유 | 전달 | 접근 권한 | 액세스 | 邀请 | 邀請 | 分享 | 共享 | 转发 | 轉寄
  | 轉傳 | 访问权限 | 存取權 | 授权 | 授權 | เชิญ | แชร์ | ส่งต่อ | ให้สิทธิ์
  `,
  true,
)

/** Whether the name of a field asks for one of those things, and not for a text to someone. */
export function asksDatum(label: string) {
  const name = bare(label)

  return ASKS.test(name) && !WRITES.test(name)
}

/** Whether the name of a field says that a message is written in it. */
export const writesTo = (label: string) => WRITES.test(bare(label))

/** Whether the name of a button says that it hands something over to someone. */
export const handsOver = (label: string) => HANDS_OVER.test(bare(label))
