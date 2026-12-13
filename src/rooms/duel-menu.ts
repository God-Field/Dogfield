import { mobileSoundButton, createFittedLabel, fitLabels, mobileElement, whileDisabled } from '../ui/mobile-controls';
import {BASE_RATING} from '../domain/constants';
import {cloudFunction, firestoreDocument} from '../services/protocol';
import {surfaceSize, radius, screen} from '../ui/theme';
import {colors} from '../ui/palette';
import {DUEL_PROGRESS_ICON, RANKING_ICON} from '../ui/icons';
import type {HomePage} from '../app/home-page';
import { HomePageLayer } from '../ui/home-controls';
import { createAnimatedContainer } from '../ui/elements';
import { Card } from '../ui/components';
import { DuelRecordRow } from '../ui/decorative';
import { createScreenBackground } from '../ui/assets';
import { state } from '../app/runtime';
import { GameModeDuel } from '../domain/enums';
import {sounds, playSound} from '../services/audio';
import { callCloudFunction, loadFirestoreDocument } from '../services/firebase';
import { isInteger, replaceFirst } from '../shared/values';
import { BarButton, createMessageBar } from '../ui/panels';

export function duelRankingRows(records: unknown) {
  if (!Array.isArray(records)) return [];
  let previousRating: number | undefined;
  let rank = 0;
  return records.map((record, index) => {
    const name = record instanceof Map ? record.get('userName') : undefined;
    const value = record instanceof Map ? record.get('rating') : undefined;
    const rating = isInteger(value) ? value : 0;
    if (rating !== previousRating) rank = index + 1;
    previousRating = rating;
    return {rank: String(rank), userName: typeof name === 'string' ? name : '', score: String(BASE_RATING + rating)};
  });
}

async function loadRankings() {
  const data = await loadFirestoreDocument(firestoreDocument.duelRankings);
  return duelRankingRows(data.get('records'));
}

type Rankings = ReturnType<typeof duelRankingRows>;

function desktopRankings(records: Rankings) {
  const scroll = createAnimatedContainer(screen.height, 10, null, 560);
  scroll.domElement.style.overflowY = 'scroll';
  const content = createAnimatedContainer(3 + 33 * records.length, null, null, 560);
  for (const [index, {rank, userName, score}] of records.entries()) {
    const element = document.createElement('div'),
      row = new DuelRecordRow(element);
    row.applySurface({...surfaceSize.rankingRow, radius: radius.small, background: colors.roseWhisper});
    row.appendLabel({text: rank, height: 30, left: null, top: null, width: 80, size: 25, color: colors.pink, bold: true, fit: true});
    row.appendLabel({text: userName, height: 30, left: 80, top: null, width: 350, size: 25, color: colors.brand, bold: true, align: 'left', fit: true});
    row.appendLabel({text: score, height: 30, left: 430, top: null, width: 100, size: 25, color: colors.blue, bold: true, fit: true});
    element.style.contentVisibility = 'auto';
    element.style.left = '5px';
    element.style.top = `${3 + 33 * index}px`;
    content.domElement.append(element);
  }
  scroll.domElement.append(content.domElement);
  return scroll.domElement;
}

function createRankings(app: HomePage, mobile: HTMLElement) {
  const title = state.translations.getDuelText('ranking');
  // Share one request per menu visit, but only build rows for the layout that opens them.
  let cached: Promise<Rankings | null> | undefined;
  async function populate(container: HTMLElement, render: (records: Rankings) => void) {
    if (container.hasChildNodes()) return true;
    const records = await (cached ??= loadRankings().catch(() => {
      cached = undefined;
      return null;
    }));
    if (!records) return false;
    if (!container.hasChildNodes()) render(records);
    return true;
  }

  const desktopButton = new BarButton(document.createElement('div'));
  const panel = new Card(document.createElement('div'));
  panel.applySurface({height: screen.height, left: 250, width: 580, background: colors.pink});
  panel.domElement.hidden = true;
  desktopButton.renderButton(440, RANKING_ICON, title, async () => {
    playSound(sounds.click);
    if (app.banner === panel) return app.setHomeBanner(null);
    app.setHomeBanner(panel);
    const loaded = await populate(panel.domElement, records => panel.domElement.append(desktopRankings(records)));
    if (loaded) panel.domElement.hidden = false;
    else if (app.banner === panel) app.setHomeBanner(null);
  }, false);

  const ranking = mobileElement('div', 'mobile-duel-ranking');
  ranking.hidden = true;
  mobile.append(ranking);
  const footer = mobileSoundButton('mobile-duel-ranking-toggle', async () => {
    if (dismissRanking()) return;
    setRankingVisible(true);
    await populate(ranking, records => {
      for (const {rank, userName, score} of records) {
        const row = document.createElement('div');
        row.append(createFittedLabel(rank), createFittedLabel(userName), createFittedLabel(score));
        ranking.append(row);
      }
    });
    fitLabels(ranking);
  }, createFittedLabel(title));
  footer.insertAdjacentHTML('afterbegin', RANKING_ICON);
  footer.setAttribute('aria-pressed', 'false');
  function setRankingVisible(visible: boolean) {
    ranking.hidden = !visible;
    footer.setAttribute('aria-pressed', String(visible));
    mobile.dispatchEvent(new Event('mobilelayoutchange', {bubbles: true}));
  }
  function dismissRanking() {
    if (ranking.hidden) return false;
    setRankingVisible(false);
    return true;
  }
  return {desktopButton, footer, dismissRanking};
}

async function loadDuelSummary() {
  const data = await callCloudFunction(cloudFunction.getRecord, {mode: 'duel'});
  const rating = data.get('rating');
  const count = data.get('gameCount');
  return {
    score: String(BASE_RATING + (isInteger(rating) ? rating : 0)),
    matches: replaceFirst(state.translations.getDuelText('gameCount'), '{{count}}', String(isInteger(count) ? count : 0)),
  };
}

function createSummary() {
  const title = state.translations.getDuelText('rating');
  const desktop = new Card(document.createElement('div'));
  desktop.applySurface({height: 160, left: 390, top: 460, width: 300, radius: radius.large, background: colors.pink});
  desktop.domElement.hidden = true;
  const mobile = mobileElement('div', 'mobile-duel-summary');
  const heading = document.createElement('strong');
  heading.textContent = title;
  const score = document.createElement('strong');
  const matches = document.createElement('span');
  mobile.append(heading, score, matches);
  void loadDuelSummary().then(record => {
    score.textContent = record.score;
    matches.textContent = record.matches;
    desktop.domElement.hidden = false;
    const label = {height: 40, left: 20, width: 260, size: 25, color: colors.roseWhisper, fit: true};
    desktop.appendLabel({...label, text: title, top: 0, bold: true});
    const background = new Card(document.createElement('div'));
    background.renderCard({
      ...surfaceSize.summaryValue, left: 5, top: 40, background: colors.roseWhisper,
      label: {text: record.score, height: 80, left: 10, top: null, width: 280, size: 50, color: colors.blue, bold: true, fit: true}
    });
    desktop.domElement.append(background.domElement);
    desktop.appendLabel({...label, text: record.matches, top: 120, align: 'right'});
  }, () => mobile.hidden = true);
  return {desktop, mobile};
}

export function createDuelMenu(app: HomePage) {
  const mobile = mobileElement('section', 'mobile-duel-screen');
  const layout = mobileElement('div', 'mobile-duel-layout');
  mobile.append(layout);
  const {desktopButton, footer, dismissRanking} = createRankings(app, mobile);
  const desktop = new HomePageLayer(desktopButton, document.createElement('div'));
  desktop.applySurface({height: screen.height, top: screen.desktopBarHeight, width: screen.width});
  app.footer.domElement.append(desktopButton.domElement);

  const title = state.translations.getDuelText('start');
  const fight = () => app.createRoomWithLanguage(GameModeDuel, state.language);
  const start = createMessageBar(title, false);
  start.setPosition(300, 280);
  start.setActionHandler(() => {
    playSound(sounds.click);
    start.dispose(0);
    return fight();
  });
  const button = mobileSoundButton('mobile-room-start', () => whileDisabled(button, fight), createFittedLabel(title));
  const summary = createSummary();
  desktop.domElement.append(createScreenBackground('menu').domElement, start.domElement, summary.desktop.domElement);
  layout.append(button, summary.mobile);
  return {desktop, mobile, footer, dismissRanking};
}

/** The native waiting panel is 660 × 300 device pixels with a 120-unit spinner. */
export function createMobileDuelWaiting(): HTMLElement {
  const screen = mobileElement('section', 'mobile-duel-waiting');
  const panel = mobileElement('div', 'mobile-duel-waiting-panel');
  panel.setAttribute('role', 'progressbar');
  panel.setAttribute('aria-label', state.translations.getModeNamesText('duel'));
  panel.innerHTML = DUEL_PROGRESS_ICON;
  screen.append(panel);
  return screen;
}
