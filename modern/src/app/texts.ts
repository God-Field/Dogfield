import {state} from '../platform';

/** Texts that the original does not have. `public/i18n` only has those of the original, and mods bring their own. */
const english = {
  credits: 'Credits',
  modes: 'Game Modes',
  saveAccount: 'Save Account',
  loadAccount: 'Load Account',
  copy: 'Copy',
  download: 'Download',
  chooseFile: 'Choose file',
  load: 'Load',
  savedAccount: 'Saved account',
  keepSecret: 'Continue on another device with this. Keep it secret: whoever has it can play as you.',
  replaces: 'This replaces the account in this browser. Save that one first if you want to keep it.',
  unknownAccount: 'This server does not know this account.',
};
type Texts = typeof english;

const languages: Record<string, Texts> = {
  en: english,
  es: {
    credits: 'Créditos', modes: 'Modos de juego', saveAccount: 'Guardar cuenta', loadAccount: 'Cargar cuenta', copy: 'Copiar', download: 'Descargar',
    chooseFile: 'Elegir archivo', load: 'Cargar', savedAccount: 'Cuenta guardada',
    keepSecret: 'Sigue con esto en otro dispositivo. Mantenlo en secreto: quien lo tenga puede jugar como tú.',
    replaces: 'Esto reemplaza la cuenta de este navegador. Guárdala antes si quieres conservarla.',
    unknownAccount: 'Este servidor no conoce esta cuenta.',
  },
  fr: {
    credits: 'Crédits', modes: 'Modes de jeu', saveAccount: 'Sauvegarder le compte', loadAccount: 'Charger un compte', copy: 'Copier', download: 'Télécharger',
    chooseFile: 'Choisir un fichier', load: 'Charger', savedAccount: 'Compte sauvegardé',
    keepSecret: 'Continuez avec ceci sur un autre appareil. Gardez-le secret : qui l’a peut jouer à votre place.',
    replaces: 'Ceci remplace le compte de ce navigateur. Sauvegardez-le d’abord si vous voulez le garder.',
    unknownAccount: 'Ce serveur ne connaît pas ce compte.',
  },
  ja: {
    credits: 'クレジット', modes: 'ゲームモード', saveAccount: 'アカウントを保存', loadAccount: 'アカウントを読み込む', copy: 'コピー', download: 'ダウンロード',
    chooseFile: 'ファイルを選択', load: '読み込む', savedAccount: '保存したアカウント',
    keepSecret: '別の端末で続きを遊べます。これを持つ人は誰でもあなたとして遊べるので、他人に見せないでください。',
    replaces: 'このブラウザのアカウントは置き換えられます。残したい場合は先に保存してください。',
    unknownAccount: 'このサーバーにないアカウントです。',
  },
  ko: {
    credits: '크레딧', modes: '게임 모드', saveAccount: '계정 저장', loadAccount: '계정 불러오기', copy: '복사', download: '다운로드',
    chooseFile: '파일 선택', load: '불러오기', savedAccount: '저장한 계정',
    keepSecret: '다른 기기에서 이어서 할 수 있습니다. 이것을 가진 사람은 누구나 당신으로 플레이할 수 있으니 비밀로 하세요.',
    replaces: '이 브라우저의 계정이 바뀝니다. 남겨 두려면 먼저 저장하세요.',
    unknownAccount: '이 서버에 없는 계정입니다.',
  },
  pt: {
    credits: 'Créditos', modes: 'Modos de jogo', saveAccount: 'Salvar conta', loadAccount: 'Carregar conta', copy: 'Copiar', download: 'Baixar',
    chooseFile: 'Escolher arquivo', load: 'Carregar', savedAccount: 'Conta salva',
    keepSecret: 'Continue com isto em outro dispositivo. Guarde segredo: quem tiver isto pode jogar como você.',
    replaces: 'Isto substitui a conta deste navegador. Salve-a antes se quiser mantê-la.',
    unknownAccount: 'Este servidor não conhece esta conta.',
  },
  ru: {
    credits: 'Авторы', modes: 'Режимы игры', saveAccount: 'Сохранить аккаунт', loadAccount: 'Загрузить аккаунт', copy: 'Копировать', download: 'Скачать',
    chooseFile: 'Выбрать файл', load: 'Загрузить', savedAccount: 'Сохранённый аккаунт',
    keepSecret: 'С этим можно продолжить на другом устройстве. Никому не показывайте: любой сможет играть от вашего имени.',
    replaces: 'Аккаунт в этом браузере будет заменён. Сначала сохраните его, если он вам нужен.',
    unknownAccount: 'Этот сервер не знает такого аккаунта.',
  },
  tr: {
    credits: 'Emeği Geçenler', modes: 'Oyun Modları', saveAccount: 'Hesabı Kaydet', loadAccount: 'Hesap Yükle', copy: 'Kopyala', download: 'İndir',
    chooseFile: 'Dosya seç', load: 'Yükle', savedAccount: 'Kayıtlı hesap',
    keepSecret: 'Bununla başka bir cihazda devam edebilirsin. Gizli tut: buna sahip olan herkes senin yerine oynayabilir.',
    replaces: 'Bu tarayıcıdaki hesabın yerine geçer. Onu saklamak istiyorsan önce kaydet.',
    unknownAccount: 'Bu sunucu bu hesabı tanımıyor.',
  },
  'zh-hans': {
    credits: '制作人员', modes: '游戏模式', saveAccount: '保存账号', loadAccount: '载入账号', copy: '复制', download: '下载',
    chooseFile: '选择文件', load: '载入', savedAccount: '已保存的账号',
    keepSecret: '可以用它在其他设备上继续游戏。请勿外传：拿到它的人都能以你的身份游戏。',
    replaces: '这会替换此浏览器中的账号。如需保留，请先保存。',
    unknownAccount: '此服务器没有这个账号。',
  },
  'zh-hant': {
    credits: '製作人員', modes: '遊戲模式', saveAccount: '儲存帳號', loadAccount: '載入帳號', copy: '複製', download: '下載',
    chooseFile: '選擇檔案', load: '載入', savedAccount: '已儲存的帳號',
    keepSecret: '可以用它在其他裝置上繼續遊戲。請勿外流：拿到它的人都能以你的身分遊戲。',
    replaces: '這會取代此瀏覽器中的帳號。如需保留，請先儲存。',
    unknownAccount: '此伺服器沒有這個帳號。',
  },
};

export const ownText = (key: keyof Texts): string => (languages[state.language.key] ?? english)[key];
