import {state} from '../platform';

/** Texts that the original does not have. `public/i18n` only has those of the original, and mods bring their own. */
const english = {credits: 'Credits', modes: 'Game Modes', cards: 'Cards', rules: 'Rules', players: 'Players', other: 'Other'};

const languages: Record<string, typeof english> = {
  es: {credits: 'Créditos', modes: 'Modos de juego', cards: 'Cartas', rules: 'Reglas', players: 'Jugadores', other: 'Otros'},
  fr: {credits: 'Crédits', modes: 'Modes de jeu', cards: 'Cartes', rules: 'Règles', players: 'Joueurs', other: 'Autres'},
  ja: {credits: 'クレジット', modes: 'ゲームモード', cards: 'カード', rules: 'ルール', players: 'プレイヤー', other: 'その他'},
  ko: {credits: '크레딧', modes: '게임 모드', cards: '카드', rules: '규칙', players: '플레이어', other: '기타'},
  pt: {credits: 'Créditos', modes: 'Modos de jogo', cards: 'Cartas', rules: 'Regras', players: 'Jogadores', other: 'Outros'},
  ru: {credits: 'Авторы', modes: 'Режимы игры', cards: 'Карты', rules: 'Правила', players: 'Игроки', other: 'Другое'},
  tr: {credits: 'Emeği Geçenler', modes: 'Oyun Modları', cards: 'Kartlar', rules: 'Kurallar', players: 'Oyuncular', other: 'Diğer'},
  'zh-hans': {credits: '制作人员', modes: '游戏模式', cards: '卡牌', rules: '规则', players: '玩家', other: '其他'},
  'zh-hant': {credits: '製作人員', modes: '遊戲模式', cards: '卡牌', rules: '規則', players: '玩家', other: '其他'},
};

export const ownText = (key: keyof typeof english): string => (languages[state.language.key] ?? english)[key];
