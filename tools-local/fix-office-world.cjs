const fs = require('fs');
const f = 'src/main.ts';
let s = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

const a = `  officeSuppressed = false;
  officeWorldWasVisible = Boolean(worldWindow && !worldWindow.isDestroyed() && worldWindow.isVisible());
  if (officeWorldWasVisible && worldWindow && !worldWindow.isDestroyed()) worldWindow.hide();
  hideDock();`;
if (!s.includes(a)) throw new Error('enter block not found');
s = s.replace(a, `  officeSuppressed = false;
  // 不依赖 isVisible() 的瞬时值：办公模式一律把整个世界层收起。
  // 世界层是全屏窗口，哪怕只剩透明背景，只要还在且 worldHovered 为 true 就会截走桌面点击。
  officeWorldWasVisible = true;
  worldHovered = false;
  if (worldWindow && !worldWindow.isDestroyed()) worldWindow.hide();
  hideDock();`);

const b = `  if (officeWorldWasVisible && worldWindow && !worldWindow.isDestroyed()) worldWindow.showInactive();
  officeWorldWasVisible = false;`;
if (!s.includes(b)) throw new Error('exit block not found');
s = s.replace(b, `  if (officeWorldWasVisible && worldWindow && !worldWindow.isDestroyed()) worldWindow.showInactive();
  officeWorldWasVisible = false;
  worldHovered = false;
  applyWorldMouse();`);

fs.writeFileSync(f, s);
console.log('office world hide hardened');
