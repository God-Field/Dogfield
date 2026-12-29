import {useEffect, useRef, useState} from 'preact/hooks';
import {isTouch, layout} from '../design/layout';
import {screenImage} from '../design/artwork';
import {
  allGameModes, firestoreDocument, GameModePrivate, getSettings, menuModes, playSound, replaceFirst, sounds, state,
  subscribeToFirestoreDocument, trimText, type GameMode,
} from '../platform';
import {Button} from '../components/controls';
import {Fit} from '../components/Fit';
import {Stage} from '../components/Stage';
import {TextForm} from '../components/TextForm';
import {modWithScreen} from '../mods/registry';
import {createRoom, openDialog, openMode} from '../app/navigation';
import './menu.css';

const passwordLimit = 20;

function chooseMode(mode: GameMode): unknown {
  if (mode.isQueue || modWithScreen(mode.key)) return openMode(mode);
  if (mode.index !== GameModePrivate.index) return createRoom(mode);
  openDialog({label: state.translations.getMenuText('roomPassword'), content: () => <PasswordForm mode={mode}/>});
}

/** The first characters a player would count, which may be longer in code units. */
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;
const characters = (text: string): string[] => segmenter
  ? Array.from(segmenter.segment(text), part => part.segment) : Array.from(text);

export function PasswordForm({mode}: {mode: GameMode}) {
  const texts = state.translations;
  const settings = getSettings();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(() => characters(settings.roomPassword ?? '').slice(0, passwordLimit).join(''));
  const [busy, setBusy] = useState(false);
  const before = useRef<{value: string; caret: number} | null>(null);
  function edit(field: HTMLInputElement) {
    const typed = characters(field.value);
    if (typed.length > passwordLimit) {
      // A full field refuses more characters and keeps the caret where it was.
      const kept = before.current ?? {value: typed.slice(0, passwordLimit).join(''), caret: field.selectionStart ?? 0};
      field.value = kept.value;
      const caret = Math.min(kept.caret, kept.value.length);
      field.setSelectionRange(caret, caret);
    }
    before.current = null;
    setValue(field.value);
  }
  async function submit() {
    const password = trimText(value);
    setValue(password);
    playSound(sounds.click);
    settings.roomPassword = password;
    settings.saveSettings();
    if (!password) return;
    setBusy(true);
    try {
      await createRoom(mode, password);
    } finally {
      setBusy(false);
    }
  }
  return <TextForm dialog class="password-form" caption={texts.getMenuText('roomPassword')} action={texts.getMenuText('setRoomPassword')}
    value={value} inputRef={input} onInput={event => edit(event.currentTarget)} busy={busy} submit={submit}
    maxLength={isTouch.value ? undefined : passwordLimit}
    onBeforeInput={({currentTarget: field}) => {
      before.current = characters(field.value).length === passwordLimit && field.selectionStart === field.selectionEnd
        ? {value: field.value, caret: field.selectionStart ?? field.value.length} : null;
    }}>
    {isTouch.value && <small class="password-count">{characters(value).length}/{passwordLimit}</small>}
  </TextForm>;
}

export function ModeCard({mode, players}: {mode: GameMode; players: number}) {
  const texts = state.translations;
  // Modes added by mods look like the one they are based on. Their styles can use `data-key`.
  return <Button class={`mode-card framed`} data-mode={allGameModes[mode.index].key} data-key={mode.key} action={() => chooseMode(mode)}>
    <Fit class="mode-name">{texts.getModeNamesText(mode.key)}</Fit>
    <span class="mode-players"><span class="steady">{replaceFirst(texts.getMenuText('userCount'), '{{count}}', String(players))}</span></span>
    {/* The desktop original never shrinks this line. */}
    {layout.value === 'desktop' ? <span class="mode-about">{texts.modeDescriptions.get(mode.key)}</span>
      : <Fit class="mode-about">{texts.modeDescriptions.get(mode.key)}</Fit>}
  </Button>;
}

export function Menu() {
  const modes = menuModes();
  const [counts, setCounts] = useState<Map<string, unknown>>(new Map());
  useEffect(() => subscribeToFirestoreDocument(firestoreDocument.userCount, setCounts), []);
  const players = (mode: GameMode) => {
    const count = counts.get(mode.key);
    return typeof count === 'number' && Number.isInteger(count) ? count : 0;
  };
  return <>
    <div class="backdrop" style={{backgroundImage: `url(${screenImage('menu')})`}}/>
    <Stage fitHeight={modes.length <= 3}>
      <div class="menu" data-crowded={modes.length > 3}>{modes.map(mode => <ModeCard key={mode.key} mode={mode} players={players(mode)}/>)}</div>
    </Stage>
  </>;
}
