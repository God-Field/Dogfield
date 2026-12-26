import {render, type ComponentChildren} from 'preact';
import './design/tokens.css';
import './design/base.css';
import './design/press.css';
import './components/controls.css';
import './app/shell.css';
import {watchLayout} from './design/layout';
import {preventPullToRefreshOnIOS, watchPresses} from './design/press';
import {preloadScreens} from './design/artwork';
import {areModsOff, closeNetworkRequests, initializeFirebase, loadTranslations, reloadIfModsChanged, state} from './platform';
import {watchSystemBack} from './app/navigation';
import {Shell} from './app/Shell';
import {page, type Page} from './app/store';
import mods from './mods/loaded';
import {addClientMods} from './mods/registry';
import {ModScreen} from './mods/ModScreen';
import {loadVolume} from './app/volume';
import {Bible} from './bible/Bible';
import {Home} from './screens/Home';
import {Menu} from './screens/Menu';
import {Credits, Settings} from './screens/Settings';
import {Duel, RankingToggle} from './rooms/Duel';
import {RoomBadge, RoomFooter, RoomOverlay, RoomPage, roomViewName} from './rooms/RoomPage';

type View = () => ComponentChildren;
const pages: Record<Page['name'], {Page: View; Badge?: View; Footer?: View; Overlay?: View}> = {
  home: {Page: Home},
  menu: {Page: Menu},
  settings: {Page: Settings},
  credits: {Page: Credits},
  mod: {Page: ModScreen},
  duel: {Page: Duel, Footer: RankingToggle},
  room: {Page: RoomPage, Badge: RoomBadge, Footer: RoomFooter, Overlay: RoomOverlay},
};

function App() {
  const {name} = page.value;
  const {Page, Badge, Footer, Overlay} = pages[name];
  return <Shell view={name === 'room' ? roomViewName() : name} bible={() => <Bible/>}
    badge={Badge && <Badge/>} footer={Footer && <Footer/>} overlay={Overlay && <Overlay/>}><Page/></Shell>;
}

async function start(): Promise<void> {
  if (!areModsOff()) addClientMods(mods);
  await loadTranslations();
  document.title = state.translations.getAppText('title');
  document.documentElement.addEventListener('contextmenu', event => event.preventDefault());
  window.addEventListener('pagehide', closeNetworkRequests);
  preloadScreens();
  await initializeFirebase(() => void reloadIfModsChanged());
  loadVolume();
  watchLayout();
  watchSystemBack();
  preventPullToRefreshOnIOS();
  // A language chosen in Settings reloads the page and returns there.
  if (window.history.state?.mobileSettings === true) {
    window.history.replaceState(null, '');
    page.value = {name: 'settings'};
  }
  const root = document.getElementById('app')!;
  watchPresses(root);
  render(<App/>, root);
}
void start();
