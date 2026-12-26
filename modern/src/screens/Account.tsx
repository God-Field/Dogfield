import {useState} from 'preact/hooks';
import {ensureUser, takeOverAccount} from '../app/navigation';
import {ownText} from '../app/texts';
import {Button} from '../components/controls';
import {Fit} from '../components/Fit';
import {TextForm} from '../components/TextForm';
import {getFirebaseIdToken, getSettings} from '../platform';
import './account.css';

/** The original's own server keeps its accounts to itself. */
export const canMoveAccount = (): boolean => window.firebase.signInWithToken !== undefined;

/** What another browser needs to go on as this player. */
async function savedAccount(): Promise<string> {
  await ensureUser();
  return JSON.stringify({userName: getSettings().userName ?? '', token: await getFirebaseIdToken()});
}

async function copy(text: string): Promise<void> {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  // Browsers only have a clipboard on secure pages, which a server at home is not.
  const field = document.createElement('textarea');
  field.value = text;
  document.body.append(field);
  field.select();
  const isCopied = document.execCommand('copy');
  field.remove();
  if (!isCopied) throw new Error('Copying failed');
}

function download(text: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
  link.download = 'godfield-account.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

export function SaveAccountDialog() {
  const [done, setDone] = useState<string | null>(null);
  const way = (name: 'copy' | 'download', save: (text: string) => unknown) => <Button class="settings-action framed" action={async () => {
    await save(await savedAccount());
    setDone(name);
  }}><Fit>{ownText(name)}{done === name && ' ✓'}</Fit></Button>;
  return <section class="account-dialog" role="dialog" aria-label={ownText('saveAccount')}>
    <strong><Fit>{ownText('saveAccount')}</Fit></strong>
    <p>{ownText('keepSecret')}</p>
    {way('copy', copy)}
    {way('download', download)}
  </section>;
}

export function LoadAccountDialog() {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [hasFailed, setFailed] = useState(false);
  const change = (next: string) => { setText(next.trim()); setFailed(false); };
  async function submit() {
    setBusy(true);
    try {
      const {userName, token} = JSON.parse(text);
      await takeOverAccount(String(userName ?? ''), String(token));
    } catch (error) {
      console.warn(error);
      setFailed(true);
      setBusy(false);
    }
  }
  return <section class="account-dialog" role="dialog" aria-label={ownText('loadAccount')}>
    <strong><Fit>{ownText('loadAccount')}</Fit></strong>
    <p data-failed={hasFailed}>{ownText(hasFailed ? 'unknownAccount' : 'replaces')}</p>
    <label class="settings-action framed pressable"><Fit>{ownText('chooseFile')}</Fit>
      <input type="file" accept=".json,application/json" onChange={async event => { change(await event.currentTarget.files?.[0]?.text() ?? ''); }}/>
    </label>
    <TextForm class="account-form" caption={ownText('savedAccount')} action={ownText('load')} value={text}
      onInput={event => change(event.currentTarget.value)} busy={busy || !text} submit={submit}/>
  </section>;
}
