/**
 * ICE WOLF — the mode launcher (one app, two games).
 *
 * 2D CLASSIC is free. 3D ADVENTURE is unlocked by the existing non-consumable
 * in-app purchase `jp.signlink.IceWolf.pro`, read through the native StoreKit 2
 * plugin `IceWolfStoreKit` that v1.1.0 already ships. Nothing here buys anything
 * on its own: in a plain browser (no plugin) the purchase button says so, and
 * the PRO state comes from the same `iceWolfProOwned` cache the two games use.
 *
 * Shared storage with the games (same keys, so one choice covers all three):
 *   iceWolfLanguage        'ja' | 'en' | 'zh-Hans' | ...   (2D and 3D read it)
 *   iceWolfLanguageChosen  '1' once the player picks a language here
 *   iceWolfProOwned        '1' | '0'                      (2D and 3D read it)
 *   iceWolfLauncherText    's' | 'm' | 'l'                (this screen only)
 */

export const VERSION = '1.3.0';
export const BUILD = 46;

export const LANG_ORDER = ['ja', 'en', 'zh-Hans', 'zh-Hant', 'ko', 'es', 'fr', 'de', 'pt', 'it', 'hi', 'id'];

/** The name each language calls itself, shown in the language sheet. */
export const LANG_NATIVE = {
  ja: '日本語',
  en: 'English',
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
  ko: '한국어',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  pt: 'Português',
  it: 'Italiano',
  hi: 'हिन्दी',
  id: 'Bahasa Indonesia',
};

export const STORAGE = {
  language: 'iceWolfLanguage',
  languageChosen: 'iceWolfLanguageChosen',
  pro: 'iceWolfProOwned',
  text: 'iceWolfLauncherText',
};

/** Launcher text size. The games keep their own HUD scale. */
export const TEXT_SCALE = { s: 1, m: 1.12, l: 1.26 };
export const TEXT_ORDER = ['s', 'm', 'l'];

export const T = {
  ja: {
    tag: '人狼を見抜け。全員凍らせるか、脱出しろ。',
    choose: 'あそびかたを選ぶ',
    chooseSub: '2Dは無料。3DはPROで解放。',
    free: '無料',
    play: 'あそぶ',
    locked: 'PROで解放',
    title2d: '2D クラシック',
    title3d: '3D アドベンチャー',
    sub2d: '氷の上の人狼ごっこ。まずはここから。',
    sub3d: '三人称カメラで、氷の世界をそのまま走る。',
    lang: '言語',
    text: '文字サイズ',
    langTitle: '言語を選ぶ',
    langHint: 'ゲームにも同じ言語が反映されます。',
    textTitle: '文字サイズ',
    textHint: 'この画面の文字だけが大きくなります。',
    small: '小',
    medium: '中',
    large: '大',
    privacy: 'プライバシー',
    privacyTitle: 'プライバシーポリシー',
    privacyBody: '言語・文字サイズ・PROの購入状態は端末内にだけ保存します。氏名・連絡先・位置情報は取得しません。オンライン対戦では、ルームコードと表示名だけをサーバーに送ります。',
    proSub: '買い切り。一度買えばずっと使えます。',
    f1: '三人称カメラの3Dモードが遊べる',
    f2: '遊園地・ロッジ・廃校・宇宙船',
    f3: '10人戦・2人狼・カスタムルール',
    f4: 'オンラインで部屋を作る',
    priceLabel: '価格',
    buy: 'PROを購入',
    restore: '購入を復元',
    close: 'とじる',
    note: '価格はApp Storeが表示する金額です。',
    thanks: 'PROが有効になりました。3Dアドベンチャーをどうぞ。',
    restored: '購入を復元しました。',
    none: '復元できる購入が見つかりません。',
    unsupported: '購入はApp Store版のアプリでのみ行えます。',
    failed: '購入を完了できませんでした。',
    pending: '購入の承認待ちです。',
    proOn: 'PRO 有効',
  },
  en: {
    tag: 'Spot the wolf. Freeze them all, or break out.',
    choose: 'Choose a mode',
    chooseSub: '2D is free. 3D unlocks with PRO.',
    free: 'FREE',
    play: 'PLAY',
    locked: 'Unlock with PRO',
    title2d: '2D CLASSIC',
    title3d: '3D ADVENTURE',
    sub2d: 'Freeze tag on the ice. Start here.',
    sub3d: 'Run the ice world in third person.',
    lang: 'Language',
    text: 'Text size',
    langTitle: 'Choose a language',
    langHint: 'The games use the same language.',
    textTitle: 'Text size',
    textHint: 'Only the text on this screen changes.',
    small: 'S',
    medium: 'M',
    large: 'L',
    privacy: 'Privacy',
    privacyTitle: 'Privacy policy',
    privacyBody: 'Your language, text size and PRO purchase state are stored only on this device. No name, contacts or location are collected. In online matches only the room code and your display name go to the server.',
    proSub: 'One-time purchase. Yours for good.',
    f1: 'The third-person 3D mode',
    f2: 'Park, lodge, school, spaceship',
    f3: '10 players, two wolves, custom rules',
    f4: 'Create online rooms',
    priceLabel: 'Price',
    buy: 'Buy PRO',
    restore: 'Restore purchase',
    close: 'Close',
    note: 'The price is the amount the App Store shows.',
    thanks: 'PRO is active. Enjoy 3D ADVENTURE.',
    restored: 'Purchase restored.',
    none: 'No purchase to restore.',
    unsupported: 'Purchases work only in the App Store app.',
    failed: 'The purchase could not be completed.',
    pending: 'The purchase is waiting for approval.',
    proOn: 'PRO ON',
  },
  'zh-Hans': {
    tag: '找出人狼。冻结所有人，或者逃出去。',
    choose: '选择玩法',
    chooseSub: '2D 免费。3D 用 PRO 解锁。',
    free: '免费',
    play: '开始',
    locked: '用 PRO 解锁',
    title2d: '2D 经典',
    title3d: '3D 冒险',
    sub2d: '冰上的人狼游戏，从这里开始。',
    sub3d: '用第三人称镜头在冰的世界奔跑。',
    lang: '语言',
    text: '文字大小',
    langTitle: '选择语言',
    langHint: '游戏也会使用同一种语言。',
    textTitle: '文字大小',
    textHint: '只改变本页面的文字大小。',
    small: '小',
    medium: '中',
    large: '大',
    privacy: '隐私',
    privacyTitle: '隐私政策',
    privacyBody: '语言、文字大小和 PRO 购买状态只保存在本机。不收集姓名、联系方式和位置信息。在线对战时只向服务器发送房间代码和显示名称。',
    proSub: '一次购买，永久使用。',
    f1: '第三人称的 3D 模式',
    f2: '游乐园、木屋、废校、宇宙船',
    f3: '10人对战、2只人狼、自定义规则',
    f4: '在线创建房间',
    priceLabel: '价格',
    buy: '购买 PRO',
    restore: '恢复购买',
    close: '关闭',
    note: '价格以 App Store 显示的金额为准。',
    thanks: 'PRO 已启用，请尽情游玩 3D 冒险。',
    restored: '已恢复购买。',
    none: '没有可恢复的购买。',
    unsupported: '只能在 App Store 版本的应用中购买。',
    failed: '购买未能完成。',
    pending: '购买正在等待批准。',
    proOn: 'PRO 已启用',
  },
  'zh-Hant': {
    tag: '找出人狼。凍結所有人，或者逃出去。',
    choose: '選擇玩法',
    chooseSub: '2D 免費。3D 用 PRO 解鎖。',
    free: '免費',
    play: '開始',
    locked: '用 PRO 解鎖',
    title2d: '2D 經典',
    title3d: '3D 冒險',
    sub2d: '冰上的人狼遊戲，從這裡開始。',
    sub3d: '用第三人稱鏡頭在冰的世界奔跑。',
    lang: '語言',
    text: '文字大小',
    langTitle: '選擇語言',
    langHint: '遊戲也會使用同一種語言。',
    textTitle: '文字大小',
    textHint: '只改變本頁面的文字大小。',
    small: '小',
    medium: '中',
    large: '大',
    privacy: '隱私',
    privacyTitle: '隱私政策',
    privacyBody: '語言、文字大小和 PRO 購買狀態只保存在本機。不收集姓名、聯絡方式和位置資訊。線上對戰時只向伺服器傳送房間代碼和顯示名稱。',
    proSub: '一次購買，永久使用。',
    f1: '第三人稱的 3D 模式',
    f2: '遊樂園、木屋、廢校、宇宙船',
    f3: '10人對戰、2隻人狼、自訂規則',
    f4: '線上建立房間',
    priceLabel: '價格',
    buy: '購買 PRO',
    restore: '恢復購買',
    close: '關閉',
    note: '價格以 App Store 顯示的金額為準。',
    thanks: 'PRO 已啟用，請盡情遊玩 3D 冒險。',
    restored: '已恢復購買。',
    none: '沒有可恢復的購買。',
    unsupported: '只能在 App Store 版本的應用程式中購買。',
    failed: '購買未能完成。',
    pending: '購買正在等待批准。',
    proOn: 'PRO 已啟用',
  },
  ko: {
    tag: '늑대를 찾아라. 모두 얼리거나, 탈출하라.',
    choose: '플레이 방식 선택',
    chooseSub: '2D는 무료. 3D는 PRO로 해금.',
    free: '무료',
    play: '시작',
    locked: 'PRO로 해금',
    title2d: '2D 클래식',
    title3d: '3D 어드벤처',
    sub2d: '얼음 위의 늑대 놀이. 여기서 시작하세요.',
    sub3d: '3인칭 카메라로 얼음 세계를 달린다.',
    lang: '언어',
    text: '글자 크기',
    langTitle: '언어 선택',
    langHint: '게임에도 같은 언어가 적용됩니다.',
    textTitle: '글자 크기',
    textHint: '이 화면의 글자만 커집니다.',
    small: '작게',
    medium: '보통',
    large: '크게',
    privacy: '개인정보',
    privacyTitle: '개인정보 처리방침',
    privacyBody: '언어, 글자 크기, PRO 구매 상태는 기기 안에만 저장합니다. 이름, 연락처, 위치 정보는 수집하지 않습니다. 온라인 대전에서는 방 코드와 표시 이름만 서버로 보냅니다.',
    proSub: '1회 구매로 계속 사용.',
    f1: '3인칭 3D 모드',
    f2: '놀이공원, 롯지, 폐교, 우주선',
    f3: '10인전, 늑대 2명, 사용자 규칙',
    f4: '온라인 방 만들기',
    priceLabel: '가격',
    buy: 'PRO 구매',
    restore: '구매 복원',
    close: '닫기',
    note: '가격은 App Store가 표시하는 금액입니다.',
    thanks: 'PRO가 활성화되었습니다. 3D 어드벤처를 즐기세요.',
    restored: '구매를 복원했습니다.',
    none: '복원할 구매가 없습니다.',
    unsupported: '구매는 App Store 버전 앱에서만 가능합니다.',
    failed: '구매를 완료하지 못했습니다.',
    pending: '구매 승인을 기다리는 중입니다.',
    proOn: 'PRO 사용 중',
  },
  es: {
    tag: 'Descubre al lobo. Congélalos a todos o escapa.',
    choose: 'Elige un modo',
    chooseSub: '2D es gratis. 3D se abre con PRO.',
    free: 'GRATIS',
    play: 'JUGAR',
    locked: 'Abrir con PRO',
    title2d: '2D CLÁSICO',
    title3d: '3D AVENTURA',
    sub2d: 'El juego del lobo sobre el hielo. Empieza aquí.',
    sub3d: 'Recorre el mundo de hielo en tercera persona.',
    lang: 'Idioma',
    text: 'Tamaño',
    langTitle: 'Elige idioma',
    langHint: 'Los juegos usan el mismo idioma.',
    textTitle: 'Tamaño del texto',
    textHint: 'Solo cambia el texto de esta pantalla.',
    small: 'Peq.',
    medium: 'Med.',
    large: 'Grande',
    privacy: 'Privacidad',
    privacyTitle: 'Política de privacidad',
    privacyBody: 'El idioma, el tamaño del texto y el estado de compra PRO se guardan solo en este dispositivo. No se recogen nombre, contactos ni ubicación. En partidas en línea solo se envían al servidor el código de sala y tu nombre visible.',
    proSub: 'Compra única. Para siempre.',
    f1: 'El modo 3D en tercera persona',
    f2: 'Parque, refugio, escuela, nave',
    f3: '10 jugadores, dos lobos, reglas propias',
    f4: 'Crear salas en línea',
    priceLabel: 'Precio',
    buy: 'Comprar PRO',
    restore: 'Restaurar compra',
    close: 'Cerrar',
    note: 'El precio es el que muestra el App Store.',
    thanks: 'PRO está activo. Disfruta de 3D AVENTURA.',
    restored: 'Compra restaurada.',
    none: 'No hay compras que restaurar.',
    unsupported: 'Las compras solo funcionan en la app de App Store.',
    failed: 'No se pudo completar la compra.',
    pending: 'La compra espera aprobación.',
    proOn: 'PRO ACTIVO',
  },
  fr: {
    tag: 'Démasquez le loup. Congelez-les tous, ou échappez-vous.',
    choose: 'Choisir un mode',
    chooseSub: '2D est gratuit. 3D se débloque avec PRO.',
    free: 'GRATUIT',
    play: 'JOUER',
    locked: 'Débloquer avec PRO',
    title2d: '2D CLASSIQUE',
    title3d: '3D AVENTURE',
    sub2d: 'Le jeu du loup sur la glace. Commencez ici.',
    sub3d: 'Parcourez le monde de glace en vue subjective.',
    lang: 'Langue',
    text: 'Taille du texte',
    langTitle: 'Choisir la langue',
    langHint: 'Les jeux utilisent la même langue.',
    textTitle: 'Taille du texte',
    textHint: 'Seul le texte de cet écran change.',
    small: 'P',
    medium: 'M',
    large: 'G',
    privacy: 'Confidentialité',
    privacyTitle: 'Politique de confidentialité',
    privacyBody: 'La langue, la taille du texte et l’état d’achat PRO sont enregistrés uniquement sur cet appareil. Aucun nom, contact ni position ne sont collectés. En ligne, seuls le code de salle et votre nom affiché sont envoyés au serveur.',
    proSub: 'Achat unique. À vie.',
    f1: 'Le mode 3D en vue troisième personne',
    f2: 'Parc, chalet, école, vaisseau',
    f3: '10 joueurs, deux loups, règles libres',
    f4: 'Créer des salons en ligne',
    priceLabel: 'Prix',
    buy: 'Acheter PRO',
    restore: 'Restaurer l’achat',
    close: 'Fermer',
    note: 'Le prix est celui affiché par l’App Store.',
    thanks: 'PRO est actif. Bonne aventure 3D.',
    restored: 'Achat restauré.',
    none: 'Aucun achat à restaurer.',
    unsupported: 'Les achats fonctionnent uniquement dans l’app App Store.',
    failed: 'L’achat n’a pas pu être terminé.',
    pending: 'L’achat attend une approbation.',
    proOn: 'PRO ACTIF',
  },
  de: {
    tag: 'Finde den Wolf. Friere alle ein oder entkomme.',
    choose: 'Modus wählen',
    chooseSub: '2D ist gratis. 3D wird mit PRO frei.',
    free: 'GRATIS',
    play: 'SPIELEN',
    locked: 'Mit PRO freischalten',
    title2d: '2D KLASSIK',
    title3d: '3D ABENTEUER',
    sub2d: 'Das Wolfsspiel auf dem Eis. Starte hier.',
    sub3d: 'Laufe die Eiswelt in der dritten Person.',
    lang: 'Sprache',
    text: 'Textgröße',
    langTitle: 'Sprache wählen',
    langHint: 'Die Spiele nutzen dieselbe Sprache.',
    textTitle: 'Textgröße',
    textHint: 'Nur der Text dieses Bildschirms ändert sich.',
    small: 'K',
    medium: 'M',
    large: 'G',
    privacy: 'Datenschutz',
    privacyTitle: 'Datenschutzerklärung',
    privacyBody: 'Sprache, Textgröße und PRO-Kaufstatus werden nur auf diesem Gerät gespeichert. Name, Kontakte und Standort werden nicht erfasst. Online gehen nur Raumcode und Anzeigename an den Server.',
    proSub: 'Einmal kaufen, für immer nutzen.',
    f1: 'Der 3D-Modus in der dritten Person',
    f2: 'Park, Lodge, Schule, Raumschiff',
    f3: '10 Spieler, zwei Wölfe, eigene Regeln',
    f4: 'Online-Räume erstellen',
    priceLabel: 'Preis',
    buy: 'PRO kaufen',
    restore: 'Kauf wiederherstellen',
    close: 'Schließen',
    note: 'Der Preis ist der im App Store angezeigte Betrag.',
    thanks: 'PRO ist aktiv. Viel Spaß mit 3D ABENTEUER.',
    restored: 'Kauf wiederhergestellt.',
    none: 'Kein Kauf zum Wiederherstellen gefunden.',
    unsupported: 'Käufe sind nur in der App-Store-Version möglich.',
    failed: 'Der Kauf konnte nicht abgeschlossen werden.',
    pending: 'Der Kauf wartet auf Freigabe.',
    proOn: 'PRO AKTIV',
  },
  pt: {
    tag: 'Encontre o lobo. Congele todos ou escape.',
    choose: 'Escolha um modo',
    chooseSub: '2D é grátis. 3D abre com PRO.',
    free: 'GRÁTIS',
    play: 'JOGAR',
    locked: 'Abrir com PRO',
    title2d: '2D CLÁSSICO',
    title3d: '3D AVENTURA',
    sub2d: 'O jogo do lobo no gelo. Comece aqui.',
    sub3d: 'Percorra o mundo de gelo em terceira pessoa.',
    lang: 'Idioma',
    text: 'Tamanho do texto',
    langTitle: 'Escolher idioma',
    langHint: 'Os jogos usam o mesmo idioma.',
    textTitle: 'Tamanho do texto',
    textHint: 'Só o texto desta tela muda.',
    small: 'P',
    medium: 'M',
    large: 'G',
    privacy: 'Privacidade',
    privacyTitle: 'Política de privacidade',
    privacyBody: 'O idioma, o tamanho do texto e o estado da compra PRO ficam apenas neste aparelho. Não são coletados nome, contatos nem localização. Em partidas online, só o código da sala e o nome exibido vão para o servidor.',
    proSub: 'Compra única. Para sempre.',
    f1: 'O modo 3D em terceira pessoa',
    f2: 'Parque, chalé, escola, nave',
    f3: '10 jogadores, dois lobos, regras próprias',
    f4: 'Criar salas online',
    priceLabel: 'Preço',
    buy: 'Comprar PRO',
    restore: 'Restaurar compra',
    close: 'Fechar',
    note: 'O preço é o valor mostrado pela App Store.',
    thanks: 'PRO está ativo. Aproveite 3D AVENTURA.',
    restored: 'Compra restaurada.',
    none: 'Nenhuma compra para restaurar.',
    unsupported: 'As compras funcionam apenas no app da App Store.',
    failed: 'Não foi possível concluir a compra.',
    pending: 'A compra aguarda aprovação.',
    proOn: 'PRO ATIVO',
  },
  it: {
    tag: 'Scopri il lupo. Congela tutti o scappa.',
    choose: 'Scegli una modalità',
    chooseSub: '2D è gratis. 3D si sblocca con PRO.',
    free: 'GRATIS',
    play: 'GIOCA',
    locked: 'Sblocca con PRO',
    title2d: '2D CLASSICO',
    title3d: '3D AVVENTURA',
    sub2d: 'Il gioco del lupo sul ghiaccio. Inizia qui.',
    sub3d: 'Corri nel mondo di ghiaccio in terza persona.',
    lang: 'Lingua',
    text: 'Dimensione testo',
    langTitle: 'Scegli la lingua',
    langHint: 'I giochi usano la stessa lingua.',
    textTitle: 'Dimensione del testo',
    textHint: 'Cambia solo il testo di questa schermata.',
    small: 'P',
    medium: 'M',
    large: 'G',
    privacy: 'Privacy',
    privacyTitle: 'Informativa sulla privacy',
    privacyBody: 'Lingua, dimensione del testo e stato dell’acquisto PRO sono salvati solo su questo dispositivo. Non vengono raccolti nome, contatti o posizione. Online solo il codice stanza e il nome visibile vanno al server.',
    proSub: 'Acquisto unico. Per sempre.',
    f1: 'La modalità 3D in terza persona',
    f2: 'Parco, rifugio, scuola, astronave',
    f3: '10 giocatori, due lupi, regole libere',
    f4: 'Crea stanze online',
    priceLabel: 'Prezzo',
    buy: 'Acquista PRO',
    restore: 'Ripristina acquisto',
    close: 'Chiudi',
    note: 'Il prezzo è quello mostrato dall’App Store.',
    thanks: 'PRO è attivo. Buona avventura 3D.',
    restored: 'Acquisto ripristinato.',
    none: 'Nessun acquisto da ripristinare.',
    unsupported: 'Gli acquisti funzionano solo nell’app App Store.',
    failed: 'Non è stato possibile completare l’acquisto.',
    pending: 'L’acquisto è in attesa di approvazione.',
    proOn: 'PRO ATTIVO',
  },
  hi: {
    tag: 'भेड़िये को पहचानो। सबको जमाओ, या भाग निकलो।',
    choose: 'खेल का तरीका चुनें',
    chooseSub: '2D मुफ़्त है। 3D, PRO से खुलता है।',
    free: 'मुफ़्त',
    play: 'खेलें',
    locked: 'PRO से खोलें',
    title2d: '2D क्लासिक',
    title3d: '3D एडवेंचर',
    sub2d: 'बर्फ़ पर भेड़िया खेल। यहीं से शुरू करें।',
    sub3d: 'थर्ड-पर्सन कैमरे से बर्फ़ की दुनिया में दौड़ें।',
    lang: 'भाषा',
    text: 'अक्षर आकार',
    langTitle: 'भाषा चुनें',
    langHint: 'खेल भी यही भाषा इस्तेमाल करेंगे।',
    textTitle: 'अक्षर आकार',
    textHint: 'सिर्फ़ इस स्क्रीन का अक्षर बड़ा होता है।',
    small: 'छोटा',
    medium: 'मध्यम',
    large: 'बड़ा',
    privacy: 'गोपनीयता',
    privacyTitle: 'गोपनीयता नीति',
    privacyBody: 'भाषा, अक्षर आकार और PRO खरीद की स्थिति सिर्फ़ इस डिवाइस में रखी जाती है। नाम, संपर्क या स्थान नहीं लिया जाता। ऑनलाइन मैच में सिर्फ़ रूम कोड और दिखने वाला नाम सर्वर पर जाता है।',
    proSub: 'एक बार खरीदें, हमेशा के लिए।',
    f1: 'थर्ड-पर्सन 3D मोड',
    f2: 'पार्क, लॉज, स्कूल, अंतरिक्ष यान',
    f3: '10 खिलाड़ी, दो भेड़िये, अपने नियम',
    f4: 'ऑनलाइन रूम बनाएँ',
    priceLabel: 'कीमत',
    buy: 'PRO खरीदें',
    restore: 'खरीद बहाल करें',
    close: 'बंद करें',
    note: 'कीमत वही है जो App Store दिखाता है।',
    thanks: 'PRO चालू है। 3D एडवेंचर का आनंद लें।',
    restored: 'खरीद बहाल हो गई।',
    none: 'बहाल करने के लिए कोई खरीद नहीं मिली।',
    unsupported: 'खरीद सिर्फ़ App Store ऐप में होती है।',
    failed: 'खरीद पूरी नहीं हो सकी।',
    pending: 'खरीद मंज़ूरी का इंतज़ार कर रही है।',
    proOn: 'PRO चालू',
  },
  id: {
    tag: 'Temukan serigala. Bekukan semua, atau kabur.',
    choose: 'Pilih cara bermain',
    chooseSub: '2D gratis. 3D terbuka dengan PRO.',
    free: 'GRATIS',
    play: 'MAIN',
    locked: 'Buka dengan PRO',
    title2d: '2D KLASIK',
    title3d: '3D PETUALANGAN',
    sub2d: 'Permainan serigala di atas es. Mulai di sini.',
    sub3d: 'Jelajahi dunia es dengan kamera orang ketiga.',
    lang: 'Bahasa',
    text: 'Ukuran teks',
    langTitle: 'Pilih bahasa',
    langHint: 'Permainan memakai bahasa yang sama.',
    textTitle: 'Ukuran teks',
    textHint: 'Hanya teks di layar ini yang berubah.',
    small: 'K',
    medium: 'S',
    large: 'B',
    privacy: 'Privasi',
    privacyTitle: 'Kebijakan privasi',
    privacyBody: 'Bahasa, ukuran teks, dan status pembelian PRO hanya disimpan di perangkat ini. Nama, kontak, dan lokasi tidak diambil. Saat bermain online, hanya kode ruang dan nama tampilan yang dikirim ke server.',
    proSub: 'Beli sekali, pakai selamanya.',
    f1: 'Mode 3D kamera orang ketiga',
    f2: 'Taman, lodge, sekolah, kapal angkasa',
    f3: '10 pemain, dua serigala, aturan sendiri',
    f4: 'Buat ruang online',
    priceLabel: 'Harga',
    buy: 'Beli PRO',
    restore: 'Pulihkan pembelian',
    close: 'Tutup',
    note: 'Harga adalah jumlah yang ditampilkan App Store.',
    thanks: 'PRO aktif. Selamat menikmati 3D PETUALANGAN.',
    restored: 'Pembelian dipulihkan.',
    none: 'Tidak ada pembelian untuk dipulihkan.',
    unsupported: 'Pembelian hanya bisa di aplikasi versi App Store.',
    failed: 'Pembelian tidak dapat diselesaikan.',
    pending: 'Pembelian menunggu persetujuan.',
    proOn: 'PRO AKTIF',
  },
};

/** The line for `key` in `lang`, falling back to English then Japanese. */
export function text(lang, key) {
  const row = T[lang] || T.en;
  return row[key] ?? T.en[key] ?? T.ja[key] ?? key;
}

/** Map a locale tag ("ja-JP", "pt-BR") to one of the twelve game languages. */
export function languageFor(tag) {
  const value = String(tag || '').toLowerCase();
  if (value.startsWith('ja')) return 'ja';
  if (value.startsWith('zh')) return /hant|tw|hk|mo/.test(value) ? 'zh-Hant' : 'zh-Hans';
  if (value.startsWith('ko')) return 'ko';
  if (value.startsWith('es')) return 'es';
  if (value.startsWith('fr')) return 'fr';
  if (value.startsWith('de')) return 'de';
  if (value.startsWith('pt')) return 'pt';
  if (value.startsWith('it')) return 'it';
  if (value.startsWith('hi')) return 'hi';
  if (value.startsWith('id')) return 'id';
  if (value.startsWith('en')) return 'en';
  return null;
}

/**
 * Which language the launcher opens in.
 *
 * The saved value only wins when the player picked it here (the chosen flag),
 * exactly like the 3D game, so an "en" saved by an older build cannot pin the
 * screen to English. A phone in Japan that only claims English is Japanese:
 * that is what a WKWebView without the matching localisation reports.
 */
export function detectLanguage({ saved, chosen, tags = [], inJapan = false, shell = false } = {}) {
  if (chosen === true && LANG_ORDER.includes(saved)) return saved;
  for (const tag of tags) {
    const lang = languageFor(tag);
    if (lang && lang !== 'en') return lang;
  }
  if (shell && inJapan) return 'ja';
  if (LANG_ORDER.includes(saved) && saved !== 'en') return saved;
  return 'en';
}

/** Cycle helper shared by the text-size button: s -> m -> l -> s. */
export function nextTextScale(current) {
  const index = TEXT_ORDER.indexOf(current);
  if (index < 0) return 'm';
  return TEXT_ORDER[(index + 1) % TEXT_ORDER.length];
}

/** StoreKit's answer, reduced to what this screen shows. */
export function readStatus(res) {
  if (!res || typeof res !== 'object') return { supported: false, pro: false, priceText: '' };
  return {
    supported: Boolean(res.supported),
    pro: Boolean(res.pro),
    priceText: typeof res.priceText === 'string' ? res.priceText : '',
  };
}

/**
 * The store the launcher talks to.
 *
 * `plugin` is the native IceWolfStoreKit bridge. When it is absent the screen
 * still works: PRO is whatever the shared cache says, purchasing reports
 * "unsupported", and restoring only reads that cache.
 */
export function createStore({ plugin = null, storage = null, params = null } = {}) {
  const get = (key) => {
    try {
      return storage ? storage.getItem(key) : null;
    } catch {
      return null;
    }
  };
  const set = (key, value) => {
    try {
      if (storage) storage.setItem(key, value);
    } catch {
      /* private mode */
    }
  };
  const cachedPro = () => get(STORAGE.pro) === '1';
  const remember = (owned) => set(STORAGE.pro, owned ? '1' : '0');
  const priceOverride = params && params.get ? params.get('price') || '' : '';

  return {
    async proStatus() {
      if (!plugin) {
        return { supported: false, pro: cachedPro(), priceText: priceOverride };
      }
      try {
        const res = readStatus(await plugin.proStatus());
        remember(res.pro);
        return { ...res, priceText: res.priceText || priceOverride };
      } catch {
        return { supported: false, pro: cachedPro(), priceText: priceOverride };
      }
    },

    async purchase() {
      if (!plugin) return { result: 'unsupported', pro: false };
      try {
        const res = (await plugin.purchase({ productId: 'jp.signlink.IceWolf.pro' })) || {};
        const pro = Boolean(res.pro);
        if (pro) remember(true);
        return { result: res.result || (pro ? 'purchased' : 'failed'), pro };
      } catch {
        return { result: 'failed', pro: cachedPro() };
      }
    },

    async restore() {
      if (!plugin) {
        const pro = cachedPro();
        return { result: pro ? 'restored' : 'none', pro };
      }
      try {
        const res = (await plugin.restore()) || {};
        const pro = Boolean(res.pro);
        remember(pro);
        return { result: res.result || (pro ? 'restored' : 'none'), pro };
      } catch {
        return { result: 'failed', pro: cachedPro() };
      }
    },
  };
}

/** Native plugin, if this page runs inside the Capacitor shell. */
function nativePlugin() {
  const cap = typeof window !== 'undefined' ? window.Capacitor : undefined;
  return cap && cap.Plugins ? cap.Plugins.IceWolfStoreKit || null : null;
}

/* ------------------------------------------------------------------ screen */
/* Everything below runs only in a document; the exported helpers above are
 * what the unit tests import. */

function boot() {
  const doc = document;
  const params = new URLSearchParams(location.search);
  const storage = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();
  const store = createStore({ plugin: nativePlugin(), storage, params });

  const state = {
    lang: 'en',
    pro: false,
    price: '',
    supported: false,
    scale: 'm',
  };

  const el = (id) => doc.getElementById(id);
  const tt = (key) => text(state.lang, key);

  /* ---- saved choices ---- */
  const savedLang = storage ? storage.getItem(STORAGE.language) : null;
  const chosen = storage ? storage.getItem(STORAGE.languageChosen) === '1' : false;
  const forcedLang = params.get('lang');
  const tags = [];
  try {
    if (Array.isArray(navigator.languages)) tags.push(...navigator.languages);
    if (navigator.language) tags.push(navigator.language);
    tags.push(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    /* old web view */
  }
  let inJapan = false;
  try {
    inJapan = Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Tokyo';
  } catch {
    /* no Intl */
  }
  state.lang = LANG_ORDER.includes(forcedLang)
    ? forcedLang
    : detectLanguage({ saved: savedLang, chosen, tags, inJapan, shell: Boolean(nativePlugin()) });
  const savedScale = storage ? storage.getItem(STORAGE.text) : null;
  state.scale = TEXT_ORDER.includes(savedScale) ? savedScale : 'm';

  /* ---- paint ---- */
  function applyLanguage() {
    doc.documentElement.lang = state.lang;
    doc.querySelectorAll('[data-i18n]').forEach((node) => {
      node.textContent = tt(node.dataset.i18n);
    });
    el('langBtn').textContent = tt('lang');
    el('textBtn').textContent = tt('text');
    el('ver').textContent = `v${VERSION} · ${BUILD}`;
    paintPro();
    paintSizes();
  }

  function applyScale() {
    doc.documentElement.style.setProperty('--ts', String(TEXT_SCALE[state.scale]));
    paintSizes();
  }

  function paintPro() {
    const locked = !state.pro;
    el('play3d').classList.toggle('locked', locked);
    el('cta3d').textContent = locked ? tt('locked') : tt('play');
    el('proTag').textContent = state.pro ? tt('proOn') : 'PRO';
    el('price').textContent = state.price || '—';
    el('sheetBadge').textContent = state.pro ? tt('proOn') : 'FREE';
  }

  function paintSizes() {
    doc.querySelectorAll('#sizeRow .size').forEach((button) => {
      button.classList.toggle('on', button.dataset.scale === state.scale);
    });
  }

  async function refresh() {
    const res = await store.proStatus();
    state.pro = Boolean(res.pro);
    state.price = res.priceText || state.price;
    state.supported = Boolean(res.supported);
    paintPro();
  }

  function toast(message) {
    const node = el('toast');
    node.textContent = message;
    node.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => {
      node.hidden = true;
    }, 2400);
  }

  function open(node) {
    node.hidden = false;
  }
  function close(node) {
    node.hidden = true;
  }
  function closeAll() {
    ['proSheet', 'langSheet', 'textSheet', 'privacySheet'].forEach((id) => close(el(id)));
  }

  /* ---- mode cards ---- */
  el('play2d').addEventListener('click', () => {
    location.href = '2d/index.html';
  });
  el('play3d').addEventListener('click', () => {
    if (state.pro) {
      location.href = '3d/index.html';
      return;
    }
    open(el('proSheet'));
    paintPro();
  });

  /* ---- PRO ---- */
  el('closeSheet').addEventListener('click', () => close(el('proSheet')));
  el('proSheet').addEventListener('click', (event) => {
    if (event.target === el('proSheet')) close(el('proSheet'));
  });

  el('buy').addEventListener('click', async () => {
    const res = await store.purchase();
    await refresh();
    if (res.pro) {
      toast(tt('thanks'));
      close(el('proSheet'));
      return;
    }
    if (res.result === 'unsupported') toast(tt('unsupported'));
    else if (res.result === 'pending') toast(tt('pending'));
    else if (res.result === 'cancelled') close(el('proSheet'));
    else if (res.result !== 'cancelled') toast(tt('failed'));
  });

  async function restore() {
    const res = await store.restore();
    await refresh();
    if (res.pro) toast(tt('restored'));
    else if (res.result === 'failed') toast(tt('failed'));
    else toast(tt('none'));
  }
  el('restore').addEventListener('click', restore);
  el('restore2').addEventListener('click', restore);

  /* ---- language ---- */
  const grid = el('langGrid');
  LANG_ORDER.forEach((code) => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'ghost lang';
    button.dataset.lang = code;
    button.textContent = LANG_NATIVE[code];
    button.lang = code;
    button.addEventListener('click', () => {
      state.lang = code;
      if (storage) {
        storage.setItem(STORAGE.language, code);
        storage.setItem(STORAGE.languageChosen, '1');
      }
      applyLanguage();
      close(el('langSheet'));
    });
    grid.appendChild(button);
  });
  const paintLangChoice = () => {
    grid.querySelectorAll('.lang').forEach((button) => {
      button.classList.toggle('on', button.dataset.lang === state.lang);
    });
  };
  el('langBtn').addEventListener('click', () => {
    paintLangChoice();
    open(el('langSheet'));
  });
  el('closeLang').addEventListener('click', () => close(el('langSheet')));
  el('langSheet').addEventListener('click', (event) => {
    if (event.target === el('langSheet')) close(el('langSheet'));
  });

  /* ---- text size ---- */
  el('textBtn').addEventListener('click', () => open(el('textSheet')));
  el('closeText').addEventListener('click', () => close(el('textSheet')));
  el('textSheet').addEventListener('click', (event) => {
    if (event.target === el('textSheet')) close(el('textSheet'));
  });
  doc.querySelectorAll('#sizeRow .size').forEach((button) => {
    button.addEventListener('click', () => {
      state.scale = button.dataset.scale;
      if (storage) storage.setItem(STORAGE.text, state.scale);
      applyScale();
      close(el('textSheet'));
    });
  });

  /* ---- privacy ---- */
  el('privacy').addEventListener('click', () => open(el('privacySheet')));
  el('closePrivacy').addEventListener('click', () => close(el('privacySheet')));
  el('privacySheet').addEventListener('click', (event) => {
    if (event.target === el('privacySheet')) close(el('privacySheet'));
  });

  doc.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeAll();
  });
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') refresh();
  });

  applyScale();
  applyLanguage();
  paintLangChoice();
  refresh();
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && document.getElementById('play2d')) {
  boot();
}
