const fs = require('fs');

function edit(file, pairs) {
  let s = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  for (const [a, b] of pairs) {
    if (!s.includes(a)) throw new Error(`${file}: not found -> ${a.slice(0, 80)}`);
    s = s.replace(a, b);
  }
  fs.writeFileSync(file, s);
}

edit('src/shared/efficiency.ts', [
  [`export function computeOrbLayout(
  pet: { x: number; y: number; width: number; height: number },
  functions: readonly EfficiencyAction[],
  workArea: { x: number; y: number; width: number; height: number },
): OrbBall[] {`,
   `export function computeOrbLayout(
  pet: { x: number; y: number; width: number; height: number },
  functions: readonly EfficiencyAction[],
  workArea: { x: number; y: number; width: number; height: number },
  /** body：全身史蒂夫，球贴窗口顶部；head：办公模式只剩头，球必须完全浮在头顶上方。 */
  anchor: 'body' | 'head' = 'body',
): OrbBall[] {`],
  [`  // 最下面一排贴着史蒂夫头顶；多排往屏幕上方叠，不往两侧铺。
  const bottomCenterY = pet.y + 10;`,
   `  // 最下面一排贴着史蒂夫头顶；多排往屏幕上方叠，不往两侧铺。
  // 办公模式窗口本身就是一颗头，不能再按“全身窗口顶部”的 +10 放，否则球压在脸上。
  const bottomCenterY = anchor === 'head' ? pet.y - size / 2 - 4 : pet.y + 10;`],
]);

edit('src/main.ts', [
  [`let officeSuppressed = false;
let officeSuppressedHwnd = '';
const OFFICE_HEAD_SIZE = 64;`,
   `let officeSuppressed = false;
let officeSuppressedHwnd = '';
/** 办公模式下世界层是隐藏的；右键菜单临时把它放出来，关菜单再收回去。 */
let worldShownForMenu = false;
const OFFICE_HEAD_SIZE = 44;`],
  [`  const bounds = petWindow.getBounds();
  // Windows 上 resizable=false 会带最小/最大约束；先放开，再设置目标尺寸，最后恢复。
  petWindow.setResizable(true);
  petWindow.setMinimumSize(64, 64);
  petWindow.setMaximumSize(4000, 4000);
  petWindow.setBounds({
    x: officeModeActive ? bounds.x + bounds.width - size : bounds.x + Math.round((bounds.width - size) / 2),
    y: bounds.y + (bounds.height - size),
    width: size,
    height: size,
  }, false);`,
   `  const bounds = petWindow.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
  const headX = clamp(bounds.x + bounds.width - size, area.x, area.x + area.width - size);
  const headY = clamp(bounds.y + bounds.height - size, area.y, area.y + area.height - size);
  // Windows 上 resizable=false 会带最小/最大约束；先放开，再设置目标尺寸，最后恢复。
  petWindow.setResizable(true);
  petWindow.setMinimumSize(32, 32);
  petWindow.setMaximumSize(4000, 4000);
  petWindow.setBounds({
    x: officeModeActive ? headX : bounds.x + Math.round((bounds.width - size) / 2),
    y: officeModeActive ? headY : bounds.y + (bounds.height - size),
    width: size,
    height: size,
  }, false);`],
  [`  orbBalls = computeOrbLayout(petWindow.getBounds(), settings.orbFunctions, screen.getDisplayMatching(petWindow.getBounds()).workArea);`,
   `  orbBalls = computeOrbLayout(petWindow.getBounds(), settings.orbFunctions, screen.getDisplayMatching(petWindow.getBounds()).workArea, officeModeActive ? 'head' : 'body');`],
  [`  orbBalls = computeOrbLayout(pet, settings.orbFunctions, area);`,
   `  orbBalls = computeOrbLayout(pet, settings.orbFunctions, area, officeModeActive ? 'head' : 'body');`],
  [`function openWorldMenu(payload: WorldMenuPayload): void {
  if (!worldWindow || worldWindow.isDestroyed()) return;
  worldMenuOpen = true;`,
   `function openWorldMenu(payload: WorldMenuPayload): void {
  if (!worldWindow || worldWindow.isDestroyed()) return;
  // 办公模式把世界层隐藏了；菜单画在世界层里，不临时显示的话右键看起来完全没反应。
  if (!worldWindow.isVisible()) {
    worldShownForMenu = true;
    worldWindow.showInactive();
  }
  worldMenuOpen = true;`],
  [`  if (wasOpen && worldWindow && !worldWindow.isDestroyed()) {
    worldWindow.setAlwaysOnTop(false);
    applyPetZOrder();
  }
  applyWorldMouse();`,
   `  if (wasOpen && worldWindow && !worldWindow.isDestroyed()) {
    worldWindow.setAlwaysOnTop(false);
    applyPetZOrder();
  }
  if (wasOpen && worldShownForMenu && worldWindow && !worldWindow.isDestroyed()) {
    worldShownForMenu = false;
    worldWindow.hide();
  }
  applyWorldMouse();`],
  [`  if (tab) {
    const openTab = () => {
      if (!dashboardWindow || dashboardWindow.isDestroyed()) return;
      dashboardWindow.webContents.send('dashboard:open-tab', tab);
    };`,
   `  if (tab) {
    // 声音中心已经并入设置页，不再单独开页签；带上锚点让小屋滚到声音分组。
    const target = tab === 'audio' ? 'settings#audio' : tab;
    const openTab = () => {
      if (!dashboardWindow || dashboardWindow.isDestroyed()) return;
      dashboardWindow.webContents.send('dashboard:open-tab', target);
    };`],
]);

console.log('office + orb fixes ok');
