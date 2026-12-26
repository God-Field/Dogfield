import {useMemo} from 'preact/hooks';
import {page} from '../app/store';
import {Stage} from '../components/Stage';
import {screenImage} from '../design/artwork';
import {Guard, screenOf} from './registry';

let visits = 0;
/** The screen of a mod, on the background and in the pixels of the other pages. Without a screen that works, Back remains. */
export function ModScreen() {
  const current = page.value;
  // Each visit starts anew, also when a screen opens itself with other props.
  const visit = useMemo(() => ++visits, [current]);
  if (current.name !== 'mod') return null;
  const {mod, screen, props} = current, View = screenOf(mod, screen);
  return <>
    <div class="backdrop" style={{backgroundImage: `url(${screenImage('menu')})`}}/>
    <Stage page="lobby">{View && <Guard key={visit} mod={mod}><View {...props}/></Guard>}</Stage>
  </>;
}
