// 用独立的 Electron 实例打开开发服务器的页面并截图，用来核对 3D 角色与设置界面的真实渲染效果。
// 用法：electron tools-local/preview-shot.cjs <pet|dashboard> <输出 png> [要执行的动作 ID]
const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow } = require('electron');

const target = process.argv[2] || 'pet';
const output = process.argv[3] || 'C:/temp/preview.png';
const action = process.argv[4] || '';
const waitMs = Number(process.argv[5] || 600);

const PAGES = {
  pet: { url: 'http://localhost:3000/pet_window/index.html', width: 264, height: 264 },
  dashboard: { url: 'http://localhost:3000/dashboard_window/index.html', width: 520, height: 700 },
  reminder: { url: 'http://localhost:3000/reminder_window/index.html', width: 390, height: 360 },
};

function log(message) {
  fs.appendFileSync('C:/temp/preview-shot.log', `${new Date().toISOString()} ${message}\n`);
}

app.whenReady().then(async () => {
  log(`ready target=${target}`);
  const page = PAGES[target];
  if (!page) throw new Error(`unknown target: ${target}`);
  const win = new BrowserWindow({
    width: page.width,
    height: page.height,
    show: true,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.on('console-message', (_event, _level, message) => log(`[page] ${message}`));
  log(`loading ${page.url}`);
  win.loadURL(page.url).then(() => log('load resolved')).catch((error) => log(`load failed ${error.message}`));
  await new Promise((resolve) => setTimeout(resolve, 3000));
  if (action) {
    // act:wolf:pet:800:1 / act:cat:carry:1500:-1 / act:wolf:feed:600:-1:sit
    const act = action.startsWith('act:') ? action.split(':') : undefined;
    const script = act
      ? `window.__petDebug && window.__petDebug.interact(${JSON.stringify(act[1] || 'wolf')}, ${JSON.stringify(act[2] || 'pet')}, ${Number(act[3] || 0)}, ${Number(act[4] || 1)}, ${act[5] === 'sit' ? 'true' : 'false'}); true`
      : target === 'reminder' && action === 'notice'
      ? `(() => {
          document.getElementById('compose-panel').classList.add('hidden');
          const panel = document.getElementById('notice-panel');
          panel.classList.remove('hidden');
          document.getElementById('window-title').textContent = '任务完成提醒';
          document.getElementById('notice-badge').textContent = '✅';
          document.getElementById('notice-title').textContent = '任务完成';
          document.getElementById('notice-meta').textContent = '刚刚';
          document.getElementById('notice-text').textContent = '史蒂夫帮你把原版材质和 3D 模型都换好了，桌宠已经重新打包。';
          document.getElementById('progress-wrap').classList.remove('hidden');
          document.getElementById('progress-value').textContent = '76%';
          document.getElementById('progress-fill').style.width = '76%';
          return 'notice-shown';
        })()`
      : target === 'dashboard' && action === 'full'
        ? `(() => {
            const list = document.getElementById('interactions-list');
            for (const [emoji, label] of [['⛏','挖矿'],['🧱','放方块'],['🍎','吃点东西']]) {
              const btn = document.createElement('button');
              btn.className = 'interaction-btn mc-button';
              btn.innerHTML = '<span>' + emoji + '</span><span>' + label + '</span>';
              list.appendChild(btn);
            }
            document.getElementById('name-input').value = '史蒂夫';
            document.getElementById('affection').textContent = '128';
            document.getElementById('mood').textContent = '86';
            document.getElementById('today-interactions').textContent = '7';
            document.getElementById('companion-minutes').innerHTML = '134<small>分钟</small>';
            return 'dashboard-filled';
          })()`
        : `window.__petDebug && window.__petDebug.setState(${JSON.stringify(action)}); true`;
    const result = await win.webContents.executeJavaScript(script).catch((error) => `err ${error.message}`);
    log(`action ${action} -> ${result}`);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: page.width, height: page.height });
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, image.toPNG());
  log(`saved ${output} (${image.getSize().width}x${image.getSize().height})`);
  app.exit(0);
});
