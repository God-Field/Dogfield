import { AnimatedElement } from '../ui/elements';
import type { HomePage } from '../app/home-page';
import { state } from '../app/state';
import { handleChatInput } from '../chat/chat';
import { MAX_CHAT_INPUT_LENGTH, MAX_PLAYERS } from '../domain/constants';
import { TeamSolo, allTeams } from '../domain/enums';
import type { RoomState } from '../domain/models';
import { roomAction } from '../services/protocol';
import { ALL_CHAT_ICON, CLOSE_ICON, SEND_ICON, TEAM_CHAT_ICON, HIDDEN_CHAT_ICON, HISTORY_ICON, LOCK_ICON, ROOM_USERS_ICON } from '../ui/icons';
import { teamBackgroundColor, teamBorderColor } from '../ui/palette';
import { createSmallTeamIcon } from '../battle/status-widgets';
import { mobileSoundButton, createFittedLabel, fitLabels, mobileButton, mobileDialog, mobileElement } from '../ui/mobile-controls';
import { useMobileLayout } from '../ui/mobile-layout';
import { screen } from '../ui/theme';
import { canStartLobbyGame, shuffleLobbyTeams, startLobbyGame, toggleLobbyEntry, type MatchmakingPage } from './matchmaking-page';
import { createMobileGfBadge, openMobileTiebreakPicker } from './tiebreak-controls';
import type { RoomController } from './room-controller';

export class MobilePrivateLobby {
  readonly element = mobileElement('section', 'mobile-private-screen');
  readonly footer = mobileElement('div', 'mobile-private-footer');
  private readonly toolbar = mobileElement('div', 'mobile-private-toolbar');
  private readonly overlay = mobileElement('section', 'mobile-private-footer-overlay');
  private readonly layout = mobileElement('div', 'mobile-private-lobby');
  private readonly log = mobileElement('section', 'mobile-private-log');
  private readonly entries = mobileElement('div', 'mobile-private-entries');
  private readonly teams = new Map(allTeams.map(team => [team, this.createTeamButton(team)]));
  private readonly count: HTMLButtonElement;
  private readonly shuffle: HTMLButtonElement;
  private readonly apocalypse: HTMLButtonElement;
  private readonly start: HTMLButtonElement;
  private view: 'chat' | 'log' | 'users' | null = null;
  private lobby: RoomState | null = null;
  private lockToggle: HTMLButtonElement | null = null;
  private decorateMessages = true;
  private logObserver: MutationObserver | null = null;

  constructor(private readonly room: RoomController, private readonly desktop: MatchmakingPage | null, private readonly application: HomePage) {
    const texts = state.translations;
    this.log.hidden = true;
    const layout = mobileElement('div', 'mobile-private-teams');
    const solo = this.teamColumn(texts.getPrivateText('solo'), [this.teams.get(TeamSolo)!]);
    const teams = this.teamColumn(texts.getPrivateText('teams'), allTeams.slice(1).map(team => this.teams.get(team)!));
    layout.append(solo, this.entries, teams);
    this.shuffle = mobileButton('mobile-room-start mobile-private-shuffle', shuffleLobbyTeams(application));
    this.apocalypse = mobileSoundButton('mobile-training-apocalypse', () => {
      openMobileTiebreakPicker(application.mobileMenu, value => {
        if (value !== this.lobby?.tiebreakGF) void room.sendRoomActionWithPayload(roomAction.setTiebreak, new Map([['gf', value]]));
      });
    });
    this.start = mobileButton('mobile-room-start mobile-private-start', startLobbyGame(application));
    this.shuffle.append(createFittedLabel(texts.getPrivateText('shuffleTeams')));
    this.start.append(createFittedLabel(texts.getPrivateText('startGame')));
    this.layout.append(layout, this.shuffle, this.apocalypse, this.start);
    this.element.append(this.layout);

    this.overlay.hidden = true;
    const chat = this.footerButton(ALL_CHAT_ICON, texts.getPrivateText('chat'), () => this.openChat());
    const log = this.footerButton(HISTORY_ICON, texts.getPrivateText('chatLog'), () => this.toggleOverlay('log'));
    this.count = this.footerButton(ROOM_USERS_ICON, '', () => this.toggleOverlay('users'));
    // Landscape shows the prophet name beside the room actions.
    const name = mobileElement('span', 'mobile-footer-name');
    name.textContent = application.userName;
    this.toolbar.append(name, chat, log, this.count);
    new ResizeObserver(() => fitLabels(this.toolbar)).observe(this.toolbar);
    this.footer.append(this.toolbar, this.log, this.overlay);
  }

  private currentUserIsOwner(): boolean {
    return this.application.userId === this.room.users[0]?.userId;
  }

  private createTeamButton(team: (typeof allTeams)[number]): HTMLButtonElement {
    const select = mobileButton('mobile-private-team', () => {
      if (this.desktop) void toggleLobbyEntry(this.desktop, team)();
    });
    select.dataset.team = team.name;
    select.style.setProperty('--team-background', teamBackgroundColor(team));
    select.style.setProperty('--team-border', teamBorderColor(team));
    select.setAttribute('aria-label', team === TeamSolo ? state.translations.getPrivateText('solo') : team.name);
    const mark = createSmallTeamIcon(team, 70).domElement;
    mark.style.position = 'relative';
    select.append(mark);
    return select;
  }

  private teamColumn(title: string, buttons: HTMLButtonElement[]): HTMLElement {
    const column = document.createElement('div');
    const label = document.createElement('strong');
    label.append(createFittedLabel(title));
    column.append(label, ...buttons);
    return column;
  }

  private footerButton(icon: string, label: string, action: () => void): HTMLButtonElement {
    const element = mobileSoundButton('mobile-private-footer-button', action);
    element.innerHTML = icon;
    element.append(createFittedLabel(label));
    return element;
  }

  update(lobby: RoomState): void {
    this.lobby = lobby;
    this.mountFloatingMessages();
    const entries = lobby.entries;
    const ownEntry = entries.find(entry => entry.userId === this.application.userId);
    this.entries.replaceChildren();
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const line = document.createElement('span');
      const entry = entries[i];
      if (entry) {
        const icon = createSmallTeamIcon(entry.team, 30).domElement;
        line.append(icon, createFittedLabel(this.room.getRoomUserName(entry.userId) ?? ''));
        line.style.backgroundColor = teamBackgroundColor(entry.team) ?? '';
        line.style.borderColor = teamBorderColor(entry.team) ?? '';
      }
      this.entries.append(line);
    }
    fitLabels(this.entries);
    for (const [team, select] of this.teams) {
      select.disabled = entries.length > 0 &&
        ((team === TeamSolo) !== (entries[0]?.team === TeamSolo) || (!ownEntry && entries.length >= MAX_PLAYERS));
      select.setAttribute('aria-pressed', String(ownEntry?.team === team));
    }
    const owner = this.currentUserIsOwner();
    this.shuffle.disabled = !owner || entries.length < 3;
    this.start.disabled = !owner || !canStartLobbyGame(entries);
    this.apocalypse.disabled = !owner;
    this.lockToggle?.setAttribute('aria-pressed', String(lobby.isLocked));
    this.apocalypse.replaceChildren(state.translations.getPrivateText('tiebreak'), createMobileGfBadge(lobby.tiebreakGF));
    this.count.lastElementChild!.textContent = state.translations.getPrivateText('userCount').replace('{{count}}', String(this.room.users.length));
    fitLabels(this.count);
    if (this.view === 'users') this.renderUsers();
  }

  mountFloatingMessages(): void {
    const floating = this.room.chatPanel?.floatingMessages.domElement;
    if (!floating) return;
    const battle = this.room.gamePage;
    const mobile = useMobileLayout();
    floating.classList.toggle('mobile-private-floating', mobile);
    floating.style.left = mobile && battle?.board.mobileLayout ? `${screen.contentLeft}px` : '';
    floating.style.top = mobile ? '0px' : '';
    floating.style.width = mobile && (!battle || battle.board.mobileLayout) ? `${screen.contentWidth}px` : `${screen.width}px`;
    const target = !mobile || battle ? this.room.domElement : this.element;
    if (floating.parentElement !== target) target.append(floating);
    floating.hidden = mobile && (!this.decorateMessages || this.view === 'log');
  }

  dismissFooterView(): boolean {
    if (this.view === null) return false;
    this.view = null;
    this.logObserver?.disconnect();
    this.logObserver = null;
    this.footer.querySelector('form')?.remove();
    this.toolbar.hidden = false;
    this.overlay.hidden = true;
    this.overlay.replaceChildren();
    this.log.hidden = true;
    this.layout.hidden = false;
    this.mountFloatingMessages();
    return true;
  }

  private openChat(): void {
    const chat = this.room.chatPanel;
    if (!chat) return;
    this.dismissFooterView();
    this.view = 'chat';
    const form = document.createElement('form');
    const close = mobileButton('mobile-private-chat-icon', () => this.dismissFooterView());
    close.innerHTML = CLOSE_ICON;
    close.setAttribute('aria-label', 'Close');
    const input = document.createElement('input');
    input.maxLength = MAX_CHAT_INPUT_LENGTH;
    input.enterKeyHint = 'send';
    const send = document.createElement('button');
    send.type = 'submit';
    send.className = 'mobile-private-chat-icon';
    send.innerHTML = SEND_ICON;
    send.setAttribute('aria-label', 'Send');
    const field = mobileElement('div', 'mobile-private-input-wrap');
    field.append(input);
    const self = this.room.gamePage?.playerRoster.findPlayerStatById(this.application.userId);
    const canUseTeam = self !== null && self !== undefined && self.team !== TeamSolo;
    const refreshAudience = () => {
      const audience = state.translations.getPrivateText(chat.isTeamAudience ? 'chatToTeam' : 'chatToAll');
      input.setAttribute('aria-label', audience);
      input.placeholder = audience;
      form.classList.toggle('team-audience', chat.isTeamAudience);
    };
    chat.setChatAudience(chat.isTeamAudience);
    if (canUseTeam) {
      const team = mobileSoundButton('mobile-private-team-audience', () => {
        chat.setChatAudience(!chat.isTeamAudience);
        team.setAttribute('aria-pressed', String(chat.isTeamAudience));
        refreshAudience();
        input.focus();
      });
      team.innerHTML = TEAM_CHAT_ICON;
      team.setAttribute('aria-label', state.translations.getPrivateText('chatToTeam'));
      team.setAttribute('aria-pressed', String(chat.isTeamAudience));
      team.addEventListener('mousedown', event => event.preventDefault());
      field.append(team);
    }
    refreshAudience();
    form.append(close, field, send);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      chat.input.domElement.value = input.value;
      const request = handleChatInput(chat)('Enter');
      input.value = chat.input.domElement.value;
      input.focus();
      await request;
    });
    this.toolbar.hidden = true;
    this.footer.append(form);
    input.focus();
  }

  private toggleOverlay(view: 'log' | 'users'): void {
    const alreadyOpen = this.view === view;
    this.dismissFooterView();
    if (alreadyOpen) return;
    this.view = view;
    if (view === 'users') {
      this.overlay.hidden = false;
      this.renderUsers();
    } else {
      this.layout.hidden = true;
      this.log.hidden = false;
      this.mountFloatingMessages();
      const history = this.room.chatPanel?.history;
      if (!history) return;
      const update = () => {
        // Reuse the sender and body styling of the desktop Oracle Log.
        const lines = history.messageEntries.map(entry => {
          const line = document.createElement('p');
          line.append(...Array.from(entry.domElement.children, part => part.cloneNode(true)));
          return line;
        });
        this.log.replaceChildren(...lines);
        this.log.scrollTop = this.log.scrollHeight;
      };
      this.logObserver = new MutationObserver(update);
      this.logObserver.observe(history.domElement, {childList: true});
      update();
    }
  }

  private renderUsers(): void {
    this.overlay.replaceChildren();
    for (const user of this.room.users) {
      const kick = mobileButton('mobile-private-user', () => this.openKickDialog(user.userId, user.displayName));
      kick.disabled = !this.currentUserIsOwner() || user.userId === this.application.userId;
      kick.append(createFittedLabel(user.displayName));
      this.overlay.append(kick);
    }
    const actions = mobileElement('div', 'mobile-private-user-actions');
    const hide = this.footerButton(HIDDEN_CHAT_ICON, '', () => {
      this.decorateMessages = !this.decorateMessages;
      const messages = this.room.chatPanel?.floatingMessages.domElement;
      if (messages) messages.hidden = !this.decorateMessages;
      this.renderUsers();
    });
    hide.setAttribute('aria-label', state.translations.getPrivateText('chat'));
    hide.setAttribute('aria-pressed', String(!this.decorateMessages));
    const locked = this.lobby?.isLocked ?? false;
    const lock = this.footerButton(LOCK_ICON, '', () => this.openLockDialog());
    lock.setAttribute('aria-label', state.translations.getPrivateText('roomLocked'));
    lock.setAttribute('aria-pressed', String(locked));
    lock.disabled = !this.currentUserIsOwner();
    actions.append(hide, lock);
    this.overlay.append(actions);
    fitLabels(this.overlay);
  }

  private openKickDialog(userId: string, name: string): void {
    const label = state.translations.getPrivateText('kick');
    const heading = document.createElement('strong');
    heading.append(createFittedLabel(name));
    const kick = mobileSoundButton('mobile-home-submit', async () => {
      if (this.room.gamePage) this.application.setHomeBanner(null);
      else this.application.mobileMenu.closeDialog();
      await this.room.sendRoomActionWithPayload(roomAction.kickUser, new Map([['userId', userId]]));
    });
    kick.append(createFittedLabel(label));
    this.showRoomDialog(label, heading, kick);
  }

  // The app's lock control is a switch: its dialog stays open and shows the room's state.
  private openLockDialog(): void {
    const label = state.translations.getPrivateText('roomLocked');
    const toggle = mobileSoundButton('mobile-private-lock', () => {
      void this.room.sendRoomActionWithPayload(roomAction.setRoomLocked, new Map([['isLocked', !this.lobby?.isLocked]]));
    });
    toggle.innerHTML = LOCK_ICON;
    toggle.append(createFittedLabel(label));
    toggle.setAttribute('aria-pressed', String(this.lobby?.isLocked ?? false));
    this.lockToggle = toggle;
    this.showRoomDialog(label, toggle);
  }

  private showRoomDialog(label: string, ...content: HTMLElement[]): void {
    const panel = mobileDialog('mobile-private-confirm', label);
    panel.append(...content);
    if (this.room.gamePage) {
      const wrapper = mobileElement('div', 'mobile-private-battle-confirm');
      wrapper.append(panel);
      const dialog = new AnimatedElement(wrapper);
      dialog.applyElementStyles(wrapper, 350, null, null, 560);
      this.application.createHomeDimmer(dialog);
      fitLabels(wrapper);
    } else {
      this.application.mobileMenu.showDialog(panel);
    }
  }
}
