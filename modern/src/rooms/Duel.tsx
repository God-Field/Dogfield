import {useEffect, useState} from 'preact/hooks';
import {signal} from '@preact/signals';
import {
  BASE_RATING, callCloudFunction, cloudFunction, firestoreDocument, icons, isInteger, loadFirestoreDocument,
  playSound, replaceFirst, sounds, state, type GameMode,
} from '../platform';
import {bibleOpen, mode as currentMode} from '../app/store';
import {createRoom} from '../app/navigation';
import {isTouch, layout} from '../design/layout';
import {screenImage} from '../design/artwork';
import {Button, Icon} from '../components/controls';
import {Fit} from '../components/Fit';
import {Stage} from '../components/Stage';
import {roomView} from './views';
import './duel.css';

interface RankingRow {rank: number; name: string; score: number}

function rankingRows(records: unknown): RankingRow[] {
  if (!Array.isArray(records)) return [];
  let rank = 0;
  let previous: number | undefined;
  return records.map((record, index) => {
    const field = (key: string): unknown => record instanceof Map ? record.get(key) : undefined;
    const name = field('userName'), value = field('rating');
    const rating = isInteger(value) ? value : 0;
    // Equal ratings share a rank.
    if (rating !== previous) rank = index + 1;
    previous = rating;
    return {rank, name: typeof name === 'string' ? name : '', score: BASE_RATING + rating};
  });
}

/** Loaded once per visit, the first time the ranking is opened. */
const ranking = signal<RankingRow[] | null>(null);
let request: Promise<void> | null = null;

function loadRanking(mode: GameMode): Promise<void> {
  return request ??= loadFirestoreDocument(firestoreDocument.rankings(mode.key)).then(
    data => { ranking.value = rankingRows(data.get('records')); },
    () => {
      request = null;
      if (layout.value === 'desktop') roomView.value = null;
    });
}

export function RankingToggle() {
  const mode = currentMode.value;
  if (!mode?.rated) return null;
  const label = state.translations.getDuelText('ranking');
  const open = roomView.value === 'ranking';
  return <Button class="ranking-toggle bar-button" aria-pressed={open} aria-label={label} sound={null} action={() => {
    playSound(sounds.click);
    roomView.value = open ? null : 'ranking';
    if (!open) void loadRanking(mode);
  }}><span class="bar-button-face"><Icon svg={icons.RANKING_ICON}/><Fit class="ranking-toggle-label" rigid={!isTouch.value}>{label}</Fit></span></Button>;
}

export function Ranking() {
  const rows = ranking.value;
  if (!rows && !isTouch.value) return null;
  return <div class="ranking"><div class="ranking-rows">
    {rows?.map(({rank, name, score}, index) => <div key={index} class="ranking-row">
      <Fit>{rank}</Fit><Fit>{name}</Fit><Fit>{score}</Fit>
    </div>)}
  </div></div>;
}

export function Summary({mode}: {mode: GameMode}) {
  const texts = state.translations;
  const [record, setRecord] = useState<{rating: number; games: number} | 'failed' | null>(null);
  useEffect(() => {
    let active = true;
    const integer = (value: unknown) => isInteger(value) ? value : 0;
    callCloudFunction(cloudFunction.getRecord, {mode: mode.key}).then(
      data => { if (active) setRecord({rating: BASE_RATING + integer(data.get('rating')), games: integer(data.get('gameCount'))}); },
      () => { if (active) setRecord('failed'); });
    return () => { active = false; };
  }, []);
  if (record === 'failed' || (!record && !isTouch.value)) return null;
  return <div class="duel-summary">
    <Fit class="duel-summary-title">{texts.getDuelText('rating')}</Fit>
    <Fit class="duel-summary-score">{record?.rating ?? ''}</Fit>
    <Fit class="duel-summary-games">{record ? replaceFirst(texts.getDuelText('gameCount'), '{{count}}', String(record.games)) : ''}</Fit>
  </div>;
}

/** Royal Duel or another queue before a match: start looking for opponents, or look at the ranking. */
export function Duel() {
  const mode = currentMode.value!;
  const [searching, setSearching] = useState(false);
  useEffect(() => () => { ranking.value = null; request = null; }, []);
  const showRanking = roomView.value === 'ranking' && !bibleOpen.value;
  return <>
    <div class="backdrop" style={{backgroundImage: `url(${screenImage('menu')})`}}/>
    <Stage page="duel" class={showRanking ? 'behind-ranking' : ''}>
      <section class="duel">
        <Button class="main-action" style={{visibility: searching && !isTouch.value ? 'hidden' : 'visible'}} action={async () => {
          setSearching(true);
          await createRoom(mode, undefined, state.language);
        }}><Fit>{state.translations.getDuelText('start')}</Fit></Button>
        {mode.rated && <Summary mode={mode}/>}
      </section>
    </Stage>
    {showRanking && <Ranking/>}
  </>;
}

/** Waiting for opponents. */
export function Matching({mode}: {mode: GameMode}) {
  const label = state.translations.getModeNamesText(mode.key);
  return <Stage unscaled>
    <section class="matching" role="progressbar" aria-label={label}>
      {isTouch.value ? <Icon class="matching-spinner" svg={icons.DUEL_PROGRESS_ICON}/> : <strong class="matching-dots">...</strong>}
    </section>
  </Stage>;
}
