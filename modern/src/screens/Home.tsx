import {useState} from 'preact/hooks';
import {isTouch} from '../design/layout';
import {screenImage} from '../design/artwork';
import {getSettings, getUserNameWidth, playSound, sounds, state, Timestamp, trimText} from '../platform';
import {Stage} from '../components/Stage';
import {TextForm} from '../components/TextForm';
import {ensureUser, enterAs, openMode} from '../app/navigation';
import {isRestoringRoom} from '../app/store';
import './home.css';

/** Counted in columns: wide characters take two. */
const maxNameWidth = 18;
/** A battle this recent is offered again after a reload. */
const restoreWindowMicroseconds = 300_000_000;

function shorten(name: string): string {
  const characters = Array.from(name);
  while (getUserNameWidth(characters.join('')) > maxNameWidth) characters.pop();
  return characters.join('');
}

async function submitName(input: string): Promise<void> {
  const settings = getSettings();
  playSound(sounds.click);
  const name = shorten(trimText(input));
  if (name !== settings.userName) {
    settings.userName = name;
    settings.clearRoomHistorySettings();
    settings.saveSettings();
  }
  if (!name) return;
  await ensureUser();
  enterAs(name);
  const previous = settings.lastGameUpdatedAt;
  const oldest = new Timestamp(Date.now(), 0, false).addMicroseconds(-restoreWindowMicroseconds);
  const restore = previous !== null && oldest.isBefore(previous);
  const mode = restore ? settings.lastMode : null;
  const roomId = restore ? settings.lastRoomId : null;
  settings.clearRoomHistorySettings();
  settings.saveSettings();
  if (mode !== null && roomId !== null) isRestoringRoom.value = true;
  openMode(mode, roomId);
}

export function StoreBadges() {
  const language = state.language;
  return <nav class="store-badges">
    <a href={`https://apps.apple.com/${language.getLanguageCode()}/app/id1536427424?l=${language.key}`}>
      <img src={`/images/badges/app-store/${language.key}.svg`} width="180" alt="App Store"/>
    </a>
    <a href={`https://play.google.com/store/apps/details?id=net.godfield&hl=${language.key}`}>
      <img src={`/images/badges/google-play/${language.key}.svg`} width="200" alt="Google Play"/>
    </a>
  </nav>;
}

export function Home() {
  const texts = state.translations;
  const [name, setName] = useState(getSettings().userName ?? '');
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      await submitName(name);
    } finally {
      setBusy(false);
    }
  }
  return <>
    <div class="backdrop" style={{backgroundImage: `url(${screenImage('home')})`}}/>
    <Stage fitHeight maxScale={1} page="home">
      <div class="home">
        <img class="home-logo" src="/images/logo.webp" width="590" height="190" alt={texts.getAppText('title')} draggable={false}/>
        <TextForm class="home-form" caption={texts.getHomeText('userName')} action={texts.getHomeText('setUserName')}
          value={name} onInput={event => setName(event.currentTarget.value)} busy={busy} submit={submit}
          maxLength={isTouch.value ? undefined : maxNameWidth} enterKeyHint="go"/>
        {!isTouch.value && <StoreBadges/>}
      </div>
    </Stage>
  </>;
}
