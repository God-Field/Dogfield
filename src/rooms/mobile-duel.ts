import { state } from '../app/state';
import { BASE_RATING } from '../domain/constants';
import { playSound, sounds } from '../services/audio';
import { loadFirestoreDocument } from '../services/firebase';
import { firestoreDocument } from '../services/protocol';
import { DUEL_PROGRESS_ICON, RANKING_ICON } from '../ui/icons';
import { mobileSoundButton, createFittedLabel, fitLabels, mobileElement, whileDisabled } from '../ui/mobile-controls';

export function createMobileDuelMenu(summary: Promise<{rating: number; count: number}>, fight: () => Promise<unknown>) {
  const texts = state.translations;
  const element = mobileElement('section', 'mobile-duel-screen');
  const layout = mobileElement('div', 'mobile-duel-layout');
  const button = mobileSoundButton('mobile-room-start', () =>
    whileDisabled(button, fight), createFittedLabel(texts.getDuelText('start')));
  const card = mobileElement('div', 'mobile-duel-summary');
  const heading = document.createElement('strong');
  heading.textContent = texts.getDuelText('rating');
  const score = document.createElement('strong');
  const matches = document.createElement('span');
  card.append(heading, score, matches);
  void summary.then(({rating, count}) => {
    score.textContent = String(BASE_RATING + rating);
    matches.textContent = texts.getDuelText('gameCount').replace('{{count}}', String(count));
  }).catch(() => card.hidden = true);
  layout.append(button, card);
  element.append(layout);

  const ranking = mobileElement('div', 'mobile-duel-ranking');
  ranking.hidden = true;
  element.append(ranking);
  const footer = document.createElement('button');
  footer.type = 'button';
  footer.className = 'mobile-duel-ranking-toggle';
  footer.innerHTML = RANKING_ICON;
  footer.append(createFittedLabel(texts.getDuelText('ranking')));
  let loaded = false;
  const setRankingVisible = (visible: boolean) => {
    ranking.hidden = !visible;
    footer.setAttribute('aria-pressed', String(visible));
    element.dispatchEvent(new Event('mobilelayoutchange', {bubbles: true}));
  };
  const dismissRanking = () => {
    if (ranking.hidden) return false;
    setRankingVisible(false);
    return true;
  };
  footer.setAttribute('aria-pressed', 'false');
  footer.addEventListener('click', async () => {
    playSound(sounds.click);
    if (dismissRanking()) return;
    setRankingVisible(true);
    if (loaded) return;
    loaded = true;
    try {
      const data = await loadFirestoreDocument(firestoreDocument.duelRankings);
      const records = data.get('records');
      if (Array.isArray(records)) {
        let previousScore: number | undefined;
        let previousRank = 0;
        for (const [index, record] of records.entries()) {
          const ratingValue = record instanceof Map ? record.get('rating') : undefined;
          const name = record instanceof Map ? record.get('userName') : undefined;
          const rating = typeof ratingValue === 'number' && Number.isInteger(ratingValue) ? ratingValue : 0;
          const user = typeof name === 'string' ? name : '';
          const rank = rating === previousScore ? previousRank : index + 1;
          previousScore = rating;
          previousRank = rank;
          const row = document.createElement('div');
          row.append(createFittedLabel(String(rank)), createFittedLabel(user), createFittedLabel(String(BASE_RATING + rating)));
          ranking.append(row);
        }
        fitLabels(ranking);
      }
    } catch {
      loaded = false;
    }
  });
  return { element, footer, dismissRanking };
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
