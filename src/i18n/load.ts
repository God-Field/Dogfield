import {allLanguages as allLanguages} from '../domain/enums';
import {decodeItemModel} from '../domain/decode';
import {asMap, decodeJson} from '../shared/collections';
import {state} from '../app/state';
import {getSettings} from '../app/settings';
import {fetchModContent, startWithMods} from '../mods';

export async function loadTranslations(): Promise<null> {
  await fetchModContent();
  const requestedCode = new URLSearchParams(window.location.search).get('lang');
  const requested = allLanguages.find(language=>language.key===requestedCode) ?? null;
  let preferred = null;
  for (const code of window.navigator.languages) {
    preferred = allLanguages.find(language=>language.key===code)
      ?? allLanguages.find(language=>code.startsWith(language.key.substring(0,2))) ?? null;
    if (preferred) break;
  }
  const fallback = getSettings().language ?? preferred ?? allLanguages[0];
  if (requested === fallback) {
    const url = new URL(window.location.href);
    url.searchParams.delete('lang');
    window.history.replaceState(window.history.state, '', url);
  }
  state.language = requested ?? fallback;
  let response = await window.fetch(`/i18n/${state.language.key}.json`);
  // A language added by a mod may only translate part of the game.
  if (response.status === 404) response = await window.fetch('/i18n/en.json');
  const data = asMap(decodeJson(await response.json()));
  const items = data.get('items');
  decodeItemModel(Array.isArray(items) ? items : []);
  startWithMods(asMap(data.get('texts')));
  return null;
}
