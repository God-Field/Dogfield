import {isTouch, isUpright} from '../design/layout';
import {allLanguages, areModsOff, getSettings, icons, playSound, sounds, state} from '../platform';
import {Button, Icon} from '../components/controls';
import {Fit} from '../components/Fit';
import {Stage} from '../components/Stage';
import {VolumeSlider} from '../components/Volume';
import {closeDialog, deleteAccount, openDialog, show} from '../app/navigation';
import {ownText} from '../app/texts';
import {MenuModes, PlayerMods} from '../rooms/Mods';
import {LoadAccountDialog, SaveAccountDialog, canMoveAccount} from './Account';
import type {ComponentChildren} from 'preact';
import type {Language} from '../../../src/domain/enums';
import './settings.css';

const languageName = (language: Language): string => state.translations.langNames.get(language.key) ?? language.key;

function saveLanguage(language: Language): void {
  const settings = getSettings();
  settings.language = language;
  settings.saveSettings();
  if (language === state.language) return closeDialog();
  const url = new URL(window.location.href);
  url.searchParams.delete('lang');
  // The reloaded page opens Settings again.
  window.history.replaceState({mobileSettings: true}, '', url);
  window.location.reload();
}

export function LanguagePicker() {
  const label = state.translations.getSettingsText('language');
  const sorted = [...allLanguages].sort((a, b) => a.key.localeCompare(b.key));
  return <section class="language-picker" role="dialog" aria-label={label}>
    {sorted.map(language => <Button key={language.key} class="settings-action framed" action={() => saveLanguage(language)}>
      <Fit>{languageName(language)}</Fit>
    </Button>)}
  </section>;
}

/** Desktop has a native list; touch opens a sheet of large buttons. */
export function LanguageControl() {
  const label = state.translations.getSettingsText('language');
  if (isUpright.value) {
    return <Button class="settings-control" action={() => openDialog({label, content: () => <LanguagePicker/>})}><Icon svg={icons.LANGUAGE_ICON}/><Fit>{label}</Fit></Button>;
  }
  if (isTouch.value) {
    return <div class="language-control">
      <Icon svg={icons.LANGUAGE_ICON}/>
      <Button aria-label={label} action={() => openDialog({label, content: () => <LanguagePicker/>})}><Fit>{languageName(state.language)}</Fit></Button>
    </div>;
  }
  return <div class="language-control">
    <Icon svg={icons.LANGUAGE_ICON}/>
    <select aria-label={label} value={state.language.key} onChange={event => {
      const key = event.currentTarget.value;
      if (key !== state.language.key) window.location.search = `?lang=${key}`;
    }}>
      {allLanguages.map(language => <option key={language.key} value={language.key}>{languageName(language)}</option>)}
    </select>
  </div>;
}

export function ActionLink({href, class: name = '', children}: {href: string; class?: string; children: string}) {
  const touch = isTouch.value;
  return <a class={`pressable settings-action framed ${name}`} href={href} target={touch ? '_blank' : undefined} rel="noopener"
    onClick={() => { if (touch) playSound(sounds.click); }}><Fit>{children}</Fit></a>;
}

export function Credit({name, major = false}: {name: string; major?: boolean}) {
  const texts = state.translations;
  const lines = [texts.getSettingsText(name), texts.getSettingsText(`${name}Credit`)];
  return <div class={`credit ${major ? 'major' : ''}`} data-credit={name}>
    {lines.map(line => <Fit>{line}</Fit>)}
  </div>;
}

export function DeleteAccountDialog() {
  const texts = state.translations;
  const title = texts.getSettingsText('deleteAccount');
  return <section class="delete-account" role="dialog" aria-label={title}>
    <strong><Fit>{title}</Fit></strong>
    <Button class="settings-action framed" action={async () => { await deleteAccount(); closeDialog(); }}>
      <Fit>{texts.getSettingsText('delete')}</Fit>
    </Button>
  </section>;
}

const translators = ['pt', 'zhHans', 'fr', 'zhHant', 'ko', 'ru', 'es', 'tr'];

/** A page of its own, which Back leaves for Settings. */
export function Credits() {
  const texts = state.translations;
  return <Stage unscaled class="settings-stage">
    <section class="settings credits">
      <div class="settings-title framed"><Fit>{texts.getAppText('title')}</Fit></div>
      {isTouch.value && <ActionLink class="settings-store" href="https://play.google.com/store/apps/details?id=net.godfield">Google Play</ActionLink>}
      <Credit name="design" major/>
      <ActionLink class="settings-author" href="https://x.com/guuji">X @guuji</ActionLink>
      <Credit name="art" major/>
      <Credit name="soundMaterials"/>
      {translators.map(language => <Credit key={language} name={`${language}Translation`}/>)}
    </section>
  </Stage>;
}

function DialogButton({label, class: name = '', children}: {label: string; class?: string; children: () => ComponentChildren}) {
  return <Button class={`settings-action framed ${name}`} action={() => openDialog({label, content: children})}><Fit>{label}</Fit></Button>;
}

export function Settings() {
  const texts = state.translations, touch = isTouch.value;
  return <Stage unscaled class="settings-stage">
    <section class="settings">
      {touch && <VolumeSlider/>}
      <LanguageControl/>
      <nav class="settings-actions">
        {canMoveAccount() && <>
          <DialogButton label={ownText('saveAccount')}>{() => <SaveAccountDialog/>}</DialogButton>
          <DialogButton label={ownText('loadAccount')}>{() => <LoadAccountDialog/>}</DialogButton>
        </>}
        <Button class="settings-action framed" action={() => show({name: 'credits'})}><Fit>{ownText('credits')}</Fit></Button>
        <ActionLink class="settings-privacy" href={touch ? 'https://godfield.net/privacy' : '/privacy'}>{texts.getSettingsText('privacyPolicy')}</ActionLink>
        <DialogButton label={texts.getSettingsText('deleteAccount')} class="settings-delete">{() => <DeleteAccountDialog/>}</DialogButton>
      </nav>
      {!areModsOff() && <><MenuModes/><PlayerMods/></>}
    </section>
  </Stage>;
}
