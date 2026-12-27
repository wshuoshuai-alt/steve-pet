import './index.css';
import '../theme/bloom.css';
import './bloom.css';
import type { EfficiencyAction, OrbRenderState } from '../../shared/efficiency';
import { orbToastPlacement } from '../../shared/efficiency';
import safeBoostIcon from '../../assets/efficiency/orbs/safe-boost.png';
import systemBoostIcon from '../../assets/efficiency/orbs/system-boost.png';
import searchIcon from '../../assets/efficiency/orbs/search.png';
import screenshotIcon from '../../assets/efficiency/orbs/screenshot.png';
import ocrIcon from '../../assets/efficiency/orbs/ocr.png';
import colorIcon from '../../assets/efficiency/orbs/color.png';
import clipboardIcon from '../../assets/efficiency/orbs/clipboard.png';
import dashboardIcon from '../../assets/efficiency/orbs/dashboard.png';

const api = window.petAPI;
const layer = document.getElementById('orb-layer') as HTMLDivElement;
const toast = document.getElementById('orb-toast') as HTMLDivElement;
const ICONS: Record<EfficiencyAction, string> = {
  'safe-boost': safeBoostIcon,
  'system-boost': systemBoostIcon,
  search: searchIcon,
  screenshot: screenshotIcon,
  ocr: ocrIcon,
  color: colorIcon,
  clipboard: clipboardIcon,
  dashboard: dashboardIcon,
};
const elements = new Map<EfficiencyAction, HTMLButtonElement>();
const states = new Map<EfficiencyAction, OrbRenderState['balls'][number]>();
const lastPaint = new WeakMap<HTMLButtonElement, { x: number; y: number; size: number; hovered: boolean; label: string; hint: string; down: boolean }>();
const intros = new Map<EfficiencyAction, Animation>();
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let layerVisible = false;
let introPending = false;
let lastOrigin = { x: 0, y: 0 };

function clearIntro(action?: EfficiencyAction): void {
  const targets = action ? [action] : [...intros.keys()];
  for (const key of targets) {
    intros.get(key)?.cancel();
    intros.delete(key);
  }
}

/**
 * 入场：从史蒂夫脑后（origin）沿一条弧线绕出来，再落到自己的位置。
 * 用 Web Animations 一次播完，不再靠 class + CSS transition 反复触发：
 * 之前闪烁就是"清 class → 等两帧 → 加 class"和 40ms 状态推送撞在一起。
 */
function playIntro(targets?: HTMLButtonElement[]): void {
  if (!layerVisible) { introPending = false; return; }
  // 页面不可见时 Chromium 会把动画快进到结束，等窗口真正显示出来再播。
  if (document.visibilityState !== 'visible') {
    if (!introPending) {
      introPending = true;
      // 兜底：不依赖 visibilitychange 一定触发，最多 200ms 后自己重试一次。
      setTimeout(() => {
        if (introPending && layerVisible) playIntro();
      }, 200);
    }
    return;
  }
  introPending = false;
  const buttons = targets ?? [...elements.values()];
  const order = [...elements.keys()];
  buttons.forEach((button) => {
    const action = button.dataset.action as EfficiencyAction | undefined;
    const ball = action ? states.get(action) : undefined;
    if (!action || !ball) return;
    clearIntro(action);
    button.classList.remove('shown');
    // 起点＝史蒂夫脑后；终点＝球位。中间用二次贝塞尔绕出一段弧，读起来像“环绕飞出”。
    const sx = lastOrigin.x - ball.x;
    const sy = lastOrigin.y - ball.y;
    const length = Math.hypot(sx, sy) || 1;
    const bend = Math.min(length * 0.34, 90) * (sx >= 0 ? 1 : -1);
    const controlX = sx * 0.5 - sy / length * bend;
    const controlY = sy * 0.5 + sx / length * bend;
    const at = (t: number) => {
      const u = 1 - t;
      return {
        x: u * u * sx + 2 * u * t * controlX,
        y: u * u * sy + 2 * u * t * controlY,
      };
    };
    const mid = at(0.56);
    const late = at(0.86);
    const delay = Math.min(Math.max(order.indexOf(action), 0) * 45, 260);
    const anim = button.animate(
      [
        { transform: `translate(-50%, -50%) translate(${sx}px, ${sy}px) scale(.18)`, opacity: 0, offset: 0 },
        { transform: `translate(-50%, -50%) translate(${mid.x * 0.82}px, ${mid.y * 0.82}px) scale(.58)`, opacity: 1, offset: 0.24 },
        { transform: `translate(-50%, -50%) translate(${mid.x}px, ${mid.y}px) scale(.88)`, opacity: 1, offset: 0.5 },
        { transform: `translate(-50%, -50%) translate(${late.x * 0.16}px, ${late.y * 0.16}px) scale(1.08)`, opacity: 1, offset: 0.84 },
        { transform: 'translate(-50%, -50%) translate(0, 0) scale(1)', opacity: 1, offset: 1 },
      ],
      { duration: 480, delay, easing: 'cubic-bezier(.2,.9,.28,1)', fill: 'both' },
    );
    anim.onfinish = () => {
      button.classList.add('shown');
      anim.cancel();
      intros.delete(action);
    };
    intros.set(action, anim);
  });
}

function tooltipShift(x: number, width: number): number {
  const half = Math.min(110, Math.max(82, window.innerWidth / 2));
  const leftLimit = x - half;
  const rightLimit = x + half;
  if (leftLimit < 8) return 8 - leftLimit;
  if (rightLimit > window.innerWidth - 8) return window.innerWidth - 8 - rightLimit;
  return 0;
}

function updateTooltip(button: HTMLButtonElement, ball: OrbRenderState['balls'][number]): void {
  const tooltip = button.querySelector('.orb-tooltip') as HTMLDivElement | null;
  if (!tooltip) return;
  const title = tooltip.querySelector('b');
  const hint = tooltip.querySelector('span');
  if (title) title.textContent = ball.label;
  if (hint) hint.textContent = ball.hint;
  const below = ball.y < 112;
  tooltip.classList.toggle('down', below);
  tooltip.style.left = `calc(50% + ${Math.round(tooltipShift(ball.x, ball.size))}px)`;
  button.title = `${ball.label} · ${ball.hint}`;
}

function createOrb(action: EfficiencyAction): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'orb';
  button.dataset.action = action;
  const image = document.createElement('img');
  image.src = ICONS[action];
  image.alt = '';
  image.draggable = false;
  const tooltip = document.createElement('span');
  tooltip.className = 'orb-tooltip';
  const title = document.createElement('b');
  const hint = document.createElement('span');
  tooltip.append(title, hint);
  button.append(image, tooltip);
  button.addEventListener('click', () => { void run(action, button); });
  button.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    if (action === 'safe-boost' || action === 'system-boost') {
      void api?.efficiency.runBuiltin('boost').catch(() => undefined);
    } else if (action === 'search') {
      void run('search', button);
    } else if (action === 'clipboard') {
      void api?.efficiency.runBuiltin('clipboard').catch(() => undefined);
    } else if (action === 'dashboard') {
      void api?.efficiency.runBuiltin('dashboard').catch(() => undefined);
    }
  });
  layer.append(button);
  return button;
}

async function run(action: EfficiencyAction, button: HTMLButtonElement): Promise<void> {
  if (!api) { showToast('效率接口不可用', true); return; }
  button.classList.add('pulse');
  setTimeout(() => button.classList.remove('pulse'), 700);
  try {
    const result = await api.efficiency.orbAction(action);
    // 安全加速成功结果由史蒂夫气泡播报 + 按钮脉冲反馈，不弹遮挡式 toast。
    if (!result.ok) showToast(result.message, true);
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error), true);
  }
}

function removeOrb(action: EfficiencyAction): void {
  clearIntro(action);
  const element = elements.get(action);
  element?.remove();
  elements.delete(action);
  states.delete(action);
}

/**
 * 窗口刚显示出来的那一两帧，Chromium 还没把这一层的合成面准备好；
 * 这时候起动画，前几帧会被丢掉，看起来就是"卡一下"。等两帧再起跑。
 */
function scheduleIntro(): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (layerVisible) playIntro();
    });
  });
}

function render(next: OrbRenderState): void {
  const nowVisible = next.visible !== false;
  if (next.origin) lastOrigin = next.origin;
  let becameVisible = false;
  if (!nowVisible) {
    if (layerVisible) {
      for (const button of elements.values()) button.classList.remove('shown');
      clearIntro();
    }
    introPending = false;
    layerVisible = false;
  } else if (!layerVisible) {
    layerVisible = true;
    becameVisible = true;
  }
  let created = false;
  const seen = new Set<EfficiencyAction>();
  next.balls.forEach((ball, index) => {
    seen.add(ball.action);
    let button = elements.get(ball.action);
    if (!button) {
      button = createOrb(ball.action);
      elements.set(ball.action, button);
      created = true;
    }
    states.set(ball.action, ball);
    const previous = lastPaint.get(button);
    const x = Math.round(ball.x);
    const y = Math.round(ball.y);
    const size = Math.round(ball.size);
    const hovered = next.hovered === ball.action;
    const down = y < 112;
    if (!previous || previous.x !== x || previous.y !== y || previous.size !== size) {
      button.style.left = `${x}px`;
      button.style.top = `${y}px`;
      button.style.width = `${size}px`;
      button.style.height = `${size}px`;
    }
    if (!previous || previous.hovered !== hovered) button.classList.toggle('hovered', hovered);
    if (!previous || previous.label !== ball.label || previous.hint !== ball.hint || previous.down !== down) {
      updateTooltip(button, ball);
    }
    lastPaint.set(button, { x, y, size, hovered, label: ball.label, hint: ball.hint, down });
  });
  for (const action of [...elements.keys()]) if (!seen.has(action)) removeOrb(action);
  if (!next.balls.length) hideToast();
  if (!nowVisible) return;
  if (becameVisible) scheduleIntro();
  else if (created) playIntro([...elements.values()].filter((button) => !button.classList.contains('shown')));
}

function showToast(message: string, error = false): void {
  if (!message) return;
  if (toastTimer) clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.toggle('error', error);
  toast.hidden = false;
  const duration = error ? 4200 : 3000;
  const balls = [...states.values()];
  const width = toast.offsetWidth || 220;
  const height = toast.offsetHeight || 44;
  const spot = orbToastPlacement(balls, width, height, {
    width: window.innerWidth,
    height: window.innerHeight,
  });
  toast.style.left = `${spot.left}px`;
  toast.style.top = `${spot.top}px`;
  toast.style.transform = spot.placement === 'center' ? 'translateX(-50%) translateY(-50%)' : 'translateX(-50%)';
  toast.style.zIndex = '50';
  toastTimer = setTimeout(hideToast, duration);
  // 让球层窗口在 toast 展示期间保持压在最上层，不会被宠物窗口/球簇挡住。
  void api?.efficiency.raiseOrbToast?.(duration + 200).catch(() => undefined);
}

function hideToast(): void {
  if (toastTimer) { clearTimeout(toastTimer); toastTimer = undefined; }
  toast.hidden = true;
}

api?.events.onOrbsState(render);
api?.events.onOrbsToast((message) => showToast(message));

// 窗口从隐藏切到可见的那一下补播入场动画（窗口隐藏期间动画不会按时间走）。
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (!introPending) return;
  playIntro();
});
