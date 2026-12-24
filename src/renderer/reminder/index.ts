import spec from '../../../pet-spec.json';
import iphoneRadarUrl from '../../assets/alarms/iphone-radar.mp3';
import vivoNewWorldUrl from '../../assets/alarms/vivo-new-world.mp3';
import type { CardActionId, PetNotice, PetSpec, Reminder, ReminderCard, ReminderPrefs } from '../../shared/contracts';
import { MC_GUI_TEXTURES } from '../../shared/mc-assets';
import './index.css';
import '../theme/bloom.css';
import './bloom.css';

const petSpec = spec as PetSpec;

// 原版泥土背景铺满窗口，跟小屋保持同一套视觉。
const dirt = MC_GUI_TEXTURES['gui/options_background.png'];
if (dirt) document.documentElement.style.setProperty('--mc-dirt', `url("${dirt}")`);

const NOTICE_TITLES: Record<PetNotice['kind'], string> = {
  'task-done': '任务完成',
  'task-failed': '任务失败',
  progress: '阶段进度',
  'wait-reply': '等你回复',
  'need-auth': '等你授权',
  focus: '专注完成',
  'mc-monitor': '存档监控',
};

const NOTICE_EMOJI: Record<PetNotice['kind'], string> = {
  'task-done': '✅',
  'task-failed': '❌',
  progress: '📌',
  'wait-reply': '🙋',
  'need-auth': '🔐',
  focus: '⏱️',
  'mc-monitor': '⛏️',
};

const CARD_EMOJI: Record<ReminderCard['kind'], string> = {
  custom: '⏰',
  focus: '⏱️',
  break: '☕',
  achievement: '🏆',
  task: '📋',
  anniversary: '🎂',
  alarm: '⏰',
  countdown: '⏳',
};

const ACTION_LABEL: Record<CardActionId, string> = {
  complete: '完成',
  snooze: '稍后',
  dismiss: '丢弃',
  break5: '休息 5 分钟',
  nextRound: '再来一轮',
};

const ACTION_PRIMARY: CardActionId[] = ['nextRound', 'break5', 'complete'];

const DEFAULT_PREFS: ReminderPrefs = {
  quietHours: { enabled: true, start: '22:30', end: '08:00' },
  snoozePresets: [5, 10, 30],
  focusPresets: [25, 45, 60],
  taskLeadMinutes: 10,
  maxCardsOnScreen: 3,
  dedupeWindowMinutes: 5,
  silentWhenFullscreen: true,
};

const composePanel = document.getElementById('compose-panel') as HTMLFormElement;
const noticePanel = document.getElementById('notice-panel') as HTMLDivElement;
const textInput = document.getElementById('reminder-text') as HTMLInputElement;
const timeInput = document.getElementById('reminder-time') as HTMLInputElement;
const cancelBtn = document.getElementById('cancel-btn') as HTMLButtonElement;
const closeBtn = document.getElementById('close-btn') as HTMLButtonElement;
const newBtn = document.getElementById('new-btn') as HTMLButtonElement;
const windowTitle = document.getElementById('window-title') as HTMLSpanElement;

let cards: ReminderCard[] = [];
let notices: PetNotice[] = [];
let prefs: ReminderPrefs = DEFAULT_PREFS;
let composeOpen = false;
let ringingCardId: string | undefined;
let activeAudio: HTMLAudioElement | undefined;

function stopRinging(): void {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = undefined;
  }
  ringingCardId = undefined;
}

function playRinging(card: ReminderCard): void {
  if (!card.sound) return;
  const url = card.sound.preset === 'custom'
    ? card.sound.customUrl
    : card.sound.preset === 'vivo' ? vivoNewWorldUrl : iphoneRadarUrl;
  if (!url) return;
  stopRinging();
  const audio = new Audio(url);
  audio.loop = true;
  audio.volume = Math.max(0, Math.min(1, card.sound.volume));
  activeAudio = audio;
  ringingCardId = card.id;
  void audio.play().catch((error) => {
    console.warn('Alarm ringtone was blocked:', error);
  });
}

/** 存档监控提醒：短促播一遍提示音，不循环、不打断正在响的闹钟。 */
function playMonitorChime(): void {
  if (activeAudio) return;
  const audio = new Audio(iphoneRadarUrl);
  audio.loop = false;
  audio.volume = 0.45;
  void audio.play().catch((error) => {
    console.warn('Monitor chime was blocked:', error);
  });
}

function setDefaultTime(): void {
  const now = new Date();
  now.setHours(now.getHours() + 1);
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  timeInput.value = `${year}-${month}-${day}T${hours}:${minutes}`;
}

function relativeTime(iso: string): string {
  const diff = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diff) || diff < 60_000) return '刚刚';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} 分钟前`;
  return new Date(iso).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

function openCompose(text?: string): void {
  composeOpen = true;
  setDefaultTime();
  if (text) textInput.value = text;
  render();
  textInput.focus();
}

function closeCompose(): void {
  composeOpen = false;
  textInput.value = '';
  setDefaultTime();
  render();
}

function focusLabel(card: ReminderCard): string {
  return card.title || (card.kind === 'focus' ? '专注完成' : '提醒');
}

async function actOnCard(card: ReminderCard, action: CardActionId): Promise<void> {
  const api = window.petAPI;
  if (!api) return;
  if (card.id === ringingCardId) stopRinging();
  try {
    if (action === 'complete') {
      await api.cards.complete(card.id);
      return;
    }
    if (action === 'dismiss') {
      await api.cards.dismiss(card.id);
      return;
    }
    if (action === 'break5') {
      await api.companion.startBreak();
      await api.cards.complete(card.id);
      return;
    }
    if (action === 'nextRound') {
      await api.companion.startFocus(card.minutes ?? 25, 'focus');
      await api.cards.complete(card.id);
    }
  } catch (error) {
    console.error('Failed to act on reminder card:', error);
  }
}

function snooze(card: ReminderCard, minutes: number): void {
  if (card.id === ringingCardId) stopRinging();
  void window.petAPI?.cards.snooze(card.id, minutes).catch((error) => {
    console.error('Failed to snooze card:', error);
  });
}

function buildSnoozeRow(card: ReminderCard): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'snooze-row';
  for (const minutes of prefs.snoozePresets) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mc-button';
    button.textContent = `${minutes} 分钟`;
    button.addEventListener('click', () => snooze(card, minutes));
    row.appendChild(button);
  }
  return row;
}

function buildCard(card: ReminderCard): HTMLElement {
  const article = document.createElement('article');
  article.className = `card priority-${card.priority}`;
  article.dataset.id = card.id;

  const head = document.createElement('div');
  head.className = 'card-head';
  const emoji = document.createElement('span');
  emoji.className = 'card-emoji';
  emoji.textContent = CARD_EMOJI[card.kind];
  const headText = document.createElement('div');
  headText.className = 'card-head-text';
  const title = document.createElement('div');
  title.className = 'card-title';
  title.textContent = focusLabel(card);
  const meta = document.createElement('div');
  meta.className = 'card-meta';
  meta.textContent = `${relativeTime(card.createdAt)}${card.snoozeCount ? ` · 已延后 ${card.snoozeCount} 次` : ''}`;
  headText.append(title, meta);
  head.append(emoji, headText);

  const body = document.createElement('div');
  body.className = 'card-body';
  body.textContent = card.body;

  article.append(head, body);

  if (card.percent !== undefined) {
    const wrap = document.createElement('div');
    wrap.className = 'card-progress';
    const label = document.createElement('span');
    label.textContent = `${Math.round(card.percent)}%`;
    const track = document.createElement('div');
    track.className = 'progress-track';
    const fill = document.createElement('div');
    fill.className = 'progress-fill';
    fill.style.width = `${Math.max(0, Math.min(100, card.percent))}%`;
    track.appendChild(fill);
    wrap.append(label, track);
    article.appendChild(wrap);
  }

  const actions = document.createElement('div');
  actions.className = 'card-actions';
  let snoozeOpen = false;
  for (const action of card.actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.act = action;
    button.className = `mc-button${ACTION_PRIMARY.includes(action) ? ' primary' : ''}${action === 'snooze' ? ' snooze-toggle' : ''}`;
    button.textContent = ACTION_LABEL[action];
    button.addEventListener('click', () => {
      if (action === 'snooze') {
        if (snoozeOpen) return;
        snoozeOpen = true;
        actions.appendChild(buildSnoozeRow(card));
        return;
      }
      void actOnCard(card, action);
    });
    actions.appendChild(button);
  }
  article.appendChild(actions);
  return article;
}

function buildNoticeCard(notice: PetNotice): HTMLElement {
  const article = document.createElement('article');
  article.className = 'card priority-2';

  const head = document.createElement('div');
  head.className = 'card-head';
  const emoji = document.createElement('span');
  emoji.className = 'card-emoji';
  emoji.textContent = NOTICE_EMOJI[notice.kind];
  const headText = document.createElement('div');
  headText.className = 'card-head-text';
  const title = document.createElement('div');
  title.className = 'card-title';
  title.textContent = NOTICE_TITLES[notice.kind];
  const meta = document.createElement('div');
  meta.className = 'card-meta';
  meta.textContent = notice.taskTitle ? `${notice.taskTitle} · ${relativeTime(notice.createdAt)}` : relativeTime(notice.createdAt);
  headText.append(title, meta);
  head.append(emoji, headText);

  const body = document.createElement('div');
  body.className = 'card-body';
  body.textContent = notice.text;

  article.append(head, body);

  if (notice.percent !== undefined) {
    const wrap = document.createElement('div');
    wrap.className = 'card-progress';
    const label = document.createElement('span');
    label.textContent = `${Math.round(notice.percent)}%`;
    const track = document.createElement('div');
    track.className = 'progress-track';
    const fill = document.createElement('div');
    fill.className = 'progress-fill';
    fill.style.width = `${Math.max(0, Math.min(100, notice.percent))}%`;
    track.appendChild(fill);
    wrap.append(label, track);
    article.appendChild(wrap);
  }

  const actions = document.createElement('div');
  actions.className = 'card-actions';
  const ack = document.createElement('button');
  ack.type = 'button';
  ack.className = 'mc-button primary';
  ack.textContent = '收到';
  ack.addEventListener('click', () => {
    ack.disabled = true;
    const pendingAck = window.petAPI?.notices.ack(notice.id) ?? Promise.resolve(false);
    void pendingAck.then(() => {
      // 确认成功后同步移除本地卡片，避免多条提醒排队时留下“幽灵卡片”。
      notices = notices.filter((item) => item.id !== notice.id);
      render();
    }).catch((error) => {
      ack.disabled = false;
      console.error('Failed to acknowledge notice:', error);
    });
  });
  actions.appendChild(ack);
  article.appendChild(actions);
  return article;
}

function render(): void {
  noticePanel.replaceChildren();

  const items: Array<{ priority: number; at: number; node: HTMLElement }> = [];
  for (const notice of notices) {
    items.push({ priority: 2, at: Date.parse(notice.createdAt), node: buildNoticeCard(notice) });
  }
  for (const card of cards) {
    items.push({ priority: card.priority, at: Date.parse(card.createdAt), node: buildCard(card) });
  }
  items.sort((a, b) => (a.priority === b.priority ? a.at - b.at : b.priority - a.priority));

  const hasCards = items.length > 0;
  const showsStack = hasCards && !composeOpen;
  noticePanel.classList.toggle('hidden', !showsStack);
  composePanel.classList.toggle('hidden', !composeOpen);

  if (showsStack) {
    for (const item of items) noticePanel.appendChild(item.node);
    const limit = Math.max(1, prefs.maxCardsOnScreen);
    if (items.length > limit) {
      const footer = document.createElement('div');
      footer.className = 'stack-footer';
      footer.textContent = `还有 ${items.length - limit} 条排在后面，往上滑可以看到`;
      noticePanel.appendChild(footer);
    }
  }
}

async function init(): Promise<void> {
  setDefaultTime();
  try {
    const profile = await window.petAPI?.profile.get();
    if (profile?.displayName) windowTitle.textContent = `${profile.displayName}的提醒`;
    const current = await window.petAPI?.prefs.get();
    if (current) prefs = current;
    cards = (await window.petAPI?.cards.list()) ?? [];
    notices = (await window.petAPI?.notices.pending()) ?? [];
    if (notices.length > 0) notices = [notices[notices.length - 1] as PetNotice];
  } catch (error) {
    console.error('Failed to load reminder state:', error);
  }
  if (cards.length === 0 && notices.length === 0) composeOpen = false;
  render();
}

/** 点标题栏 × 关闭：当前显示的是通知时顺手全部确认，避免 90 秒兜底/切模式把它又弹回来。 */
function closeReminderWindow(): void {
  stopRinging();
  const api = window.petAPI;
  if (!api) return;
  const pendingDismiss = !composeOpen && notices.length > 0
    ? api.notices.ackAll().catch((error) => {
      console.error('Failed to acknowledge notices on close:', error);
      return false;
    })
    : Promise.resolve(false);
  void pendingDismiss.finally(() => {
    void api.window.hideReminder().catch(() => {});
  });
}

closeBtn.addEventListener('click', () => {
  closeReminderWindow();
});

newBtn.addEventListener('click', () => openCompose());

cancelBtn.addEventListener('click', () => {
  closeCompose();
  void window.petAPI?.window.hideReminder().catch(() => {});
});

composePanel.addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = textInput.value.trim();
  const time = timeInput.value;
  if (!text || !time) return;
  try {
    await window.petAPI?.reminders.save({ text, dueAt: new Date(time).toISOString() });
    closeCompose();
    await window.petAPI?.window.hideReminder();
  } catch (error) {
    console.error('Failed to save reminder:', error);
  }
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (composeOpen) closeCompose();
    else closeReminderWindow();
  }
});
window.addEventListener('beforeunload', stopRinging);

window.petAPI?.events.onCards((next) => {
  const previousIds = new Set(cards.map((card) => card.id));
  cards = next;
  if (cards.length > 0) composeOpen = false;
  if (ringingCardId && !cards.some((card) => card.id === ringingCardId && card.status === 'pending')) stopRinging();
  const fresh = cards.find((card) => !previousIds.has(card.id) && card.status === 'pending' && card.sound);
  if (fresh && fresh.id !== ringingCardId) playRinging(fresh);
  render();
});

window.petAPI?.events.onNotice((notice: PetNotice) => {
  notices = [...notices.filter((item) => item.id !== notice.id), notice].slice(-5);
  composeOpen = false;
  if (notice.kind === 'mc-monitor') playMonitorChime();
  render();
});

window.petAPI?.events.onNoticeCleared(() => {
  notices = [];
  render();
});

window.petAPI?.events.onReminderCompose(() => openCompose());
window.petAPI?.events.onReminder((reminder: Reminder) => openCompose(reminder.text));

void init();
