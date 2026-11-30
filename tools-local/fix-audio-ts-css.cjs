const fs = require('fs');

function edit(file, pairs) {
  let s = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  for (const [a, b] of pairs) {
    if (!s.includes(a)) throw new Error(`${file}: not found -> ${a.slice(0, 70)}`);
    s = s.replace(a, b);
  }
  fs.writeFileSync(file, s);
}

edit('src/renderer/dashboard/index.ts', [
  [`  if (tab === 'audio') void activateAudioTab(); else stopAudioPolling();
  const height = tab === 'inventory' ? 880 : tab === 'efficiency' ? 700 : tab === 'audio' ? 820 : tab === 'companion' ? 690 : 800;`,
   `  if (tab === 'settings') void activateAudioTab(); else stopAudioPolling();
  const height = tab === 'inventory' ? 880 : tab === 'efficiency' ? 700 : tab === 'companion' ? 690 : 820;`],
  [`    if (document.body.dataset.tab !== 'audio' || document.hidden) return;`,
   `    if (document.body.dataset.tab !== 'settings' || document.hidden) return;`],
  [`api?.events.onDashboardTab((tab) => {
  if (!tab) return;
  const button = document.querySelector<HTMLButtonElement>(\`.mc-tab[data-tab="\${tab}"]\`);
  button?.click();
});`,
   `function focusAudioSettings(): void {
  const group = document.querySelector<HTMLElement>('.audio-settings-group');
  if (!group) return;
  group.scrollIntoView({ block: 'start', behavior: 'smooth' });
  group.classList.add('is-focus-flash');
  window.setTimeout(() => group.classList.remove('is-focus-flash'), 1400);
}

api?.events.onDashboardTab((target) => {
  if (!target) return;
  const [tab, anchor] = target.split('#');
  const button = document.querySelector<HTMLButtonElement>(\`.mc-tab[data-tab="\${tab}"]\`);
  button?.click();
  if (anchor === 'audio') window.setTimeout(focusAudioSettings, 650);
});`],
]);

edit('src/renderer/dashboard/index.css', [
  [`.audio-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 2px 2px 24px;
}`,
   `.audio-settings-body {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.audio-subtitle {
  margin-top: 3px;
  color: #f1dfb9;
  font-weight: 700;
  font-size: 13px;
}

.audio-settings-group.is-focus-flash {
  animation: audio-group-flash 1.2s ease-out;
}

@keyframes audio-group-flash {
  0% { box-shadow: 0 0 0 3px #ffd45e, inset 0 0 0 3px #ffd45e; }
  100% { box-shadow: 0 0 0 0 rgba(255, 212, 94, 0), inset 0 0 0 0 rgba(255, 212, 94, 0); }
}`],
]);

console.log('dashboard audio embed ok');
