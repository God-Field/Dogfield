import {state} from '../platform';

/** Texts that the original does not have. `public/i18n` only has those of the original, and mods bring their own. */
const english = {credits: 'Credits', modes: 'Game Modes'};

const languages: Record<string, typeof english> = {
  es: {credits: 'Créditos', modes: 'Modos de juego'},
  fr: {credits: 'Crédits', modes: 'Modes de jeu'},
  ja: {credits: 'クレジット', modes: 'ゲームモード'},
  ko: {credits: '크레딧', modes: '게임 모드'},
  pt: {credits: 'Créditos', modes: 'Modos de jogo'},
  ru: {credits: 'Авторы', modes: 'Режимы игры'},
  tr: {credits: 'Emeği Geçenler', modes: 'Oyun Modları'},
  'zh-hans': {credits: '制作人员', modes: '游戏模式'},
  'zh-hant': {credits: '製作人員', modes: '遊戲模式'},
};

export const ownText = (key: keyof typeof english): string => (languages[state.language.key] ?? english)[key];
