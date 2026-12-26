import {useLayoutEffect, useRef} from 'preact/hooks';
import {bibleOpen} from '../app/store';
import {closeDialog} from '../app/navigation';
import {layout} from '../design/layout';
import {icons, playSound, sounds, state, type ChatMessage} from '../platform';
import {Button, Icon} from '../components/controls';
import {Fit} from '../components/Fit';
import {closeRoomView, roomView} from '../rooms/views';
import type {Chat} from './chat';
import './chat.css';

export function Message({message}: {message: ChatMessage}) {
  return <><span class="chat-sender">{message.sender}: </span><span class={message.isTeamMessage ? 'chat-text team' : 'chat-text'}>{message.messageText}</span></>;
}

/** Messages drift from the bottom of the page to the top. */
export function FloatingMessages({chat}: {chat: Chat}) {
  const hidden = chat.isHidden.value || bibleOpen.value || (layout.value !== 'desktop' && roomView.value === 'log');
  return <div class="chat-floating" style={{visibility: hidden ? 'hidden' : 'visible'}}>
    <div class="chat-floating-stage">
      {chat.crossing.value.map(({id, message}) => <div key={id} class="chat-crossing"><Message message={message}/></div>)}
    </div>
  </div>;
}

export function ChatLog({chat}: {chat: Chat}) {
  const ref = useRef<HTMLElement>(null);
  const lines = chat.log.value;
  useLayoutEffect(() => { ref.current!.scrollTop = ref.current!.scrollHeight; }, [lines]);
  return <section ref={ref} class="chat-log" aria-label={state.translations.getPrivateText('chatLog')}
    style={{visibility: chat.isHidden.value && layout.value === 'desktop' ? 'hidden' : 'visible'}}>
    {lines.map(({id, message}) => <p key={id}><Message message={message}/></p>)}
  </section>;
}

const teamLabel = (chat: Chat): string => (!chat.team.value && chat.group.value?.label) || state.translations.getPrivateText('chatToTeam');
const audienceLabel = (chat: Chat): string => chat.toTeam.value ? teamLabel(chat) : state.translations.getPrivateText('chatToAll');

function toggleLog(): void {
  playSound(sounds.click);
  closeDialog();
  const open = bibleOpen.value || roomView.value !== 'log';
  bibleOpen.value = false;
  roomView.value = open ? 'log' : null;
}

/** Desktop: everything about chat fits in the bottom bar. */
export function ChatBar({chat}: {chat: Chat}) {
  const hidden = chat.isHidden.value;
  const label = audienceLabel(chat);
  return <div class="chat-bar">
    <div class={`chat-line ${chat.toTeam.value ? 'team' : ''}`} style={{visibility: hidden ? 'hidden' : 'visible'}}>
      <input class="chat-input" type="text" maxLength={state.rules.maxChatLength} value={chat.draft.value} aria-label={label}
        onInput={event => { chat.draft.value = event.currentTarget.value; }}
        onKeyDown={event => {
          if (event.key === 'Enter') chat.send();
          if (event.key === 'ArrowUp') chat.toggleAudience();
          if (event.key === 'ArrowDown') toggleLog();
        }}/>
      <Button class="chat-badge" sound={null} action={() => chat.toggleAudience()}>
        <span class="chat-badge-face"><Icon svg={chat.toTeam.value ? icons.TEAM_CHAT_ICON : icons.ALL_CHAT_ICON}/><Fit>{label}</Fit></span>
      </Button>
      <Button class="chat-badge history" sound={null} action={toggleLog}>
        <span class="chat-badge-face"><Icon svg={icons.HISTORY_ICON}/><Fit>{state.translations.getPrivateText('chatLog')}</Fit></span>
      </Button>
    </div>
    <Button class="bar-icon" data-on={hidden} aria-label={state.translations.getPrivateText('chat')} aria-pressed={hidden}
      action={() => { chat.isHidden.value = !hidden; }}><Icon svg={icons.HIDDEN_CHAT_ICON}/></Button>
  </div>;
}

/** Touch: the composer takes over the bottom bar and follows the keyboard. */
export function ChatComposer({chat}: {chat: Chat}) {
  const input = useRef<HTMLInputElement>(null);
  const label = audienceLabel(chat);
  useLayoutEffect(() => input.current!.focus(), []);
  return <form class={`chat-composer ${chat.toTeam.value ? 'team' : ''}`} onSubmit={event => {
    event.preventDefault();
    if (chat.send()) closeRoomView();
    else input.current!.focus();
  }}>
    <Button class="chat-composer-icon" aria-label="Close" action={() => { chat.draft.value = ''; closeRoomView(); }}><Icon svg={icons.CLOSE_ICON}/></Button>
    <div class="chat-field">
      <input ref={input} type="text" enterKeyHint="send" maxLength={state.rules.maxChatLength} aria-label={label} placeholder={label}
        value={chat.draft.value} onInput={event => { chat.draft.value = event.currentTarget.value; }}/>
      {(chat.team.value || chat.group.value) && <Button class="chat-audience" sound={null} aria-pressed={chat.toTeam.value}
        aria-label={teamLabel(chat)} onMouseDown={event => event.preventDefault()}
        action={() => { chat.toggleAudience(); input.current!.focus(); }}><Icon svg={icons.TEAM_CHAT_ICON}/></Button>}
    </div>
    <Button type="submit" class="chat-composer-icon" aria-label="Send"><Icon svg={icons.SEND_ICON}/></Button>
  </form>;
}
