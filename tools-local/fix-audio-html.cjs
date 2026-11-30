const fs = require('fs');
const f = 'src/renderer/dashboard/index.html';
let s = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

// 1) 去掉独立“声音”页签
s = s.replace('        <button class="mc-tab" data-tab="audio">声音</button>\n', '');

// 2) 抽出独立声音页整段，改成设置页里的一个分组
const start = s.indexOf('        <section class="mc-tab-page" id="tab-audio" hidden>');
const end = s.indexOf('        <section class="mc-tab-page" id="tab-settings" hidden>');
if (start < 0 || end < 0) throw new Error('audio section not found');
s = s.slice(0, start) + s.slice(end);

const audioGroup = `            <section class="mc-section settings-group audio-settings-group" data-settings-group="audio" data-keywords="声音 音量 静音 扬声器 麦克风 设备 应用 输出 输入 备注">
              <div class="mc-section-title">声音中心</div>
              <div class="audio-settings-body">
                <div class="audio-subtitle">系统总音量</div>
                <div class="audio-master-row">
                  <span class="audio-glyph" aria-hidden="true"><img id="audio-note-icon" alt=""></span>
                  <input class="audio-range" id="audio-master-range" type="range" min="0" max="100" step="1" aria-label="系统总音量">
                  <span class="audio-value" id="audio-master-value">—</span>
                  <button class="mc-btn audio-mute" id="audio-master-mute" type="button">静音</button>
                </div>
                <div class="mc-hint" id="audio-status">正在连接音频服务…</div>

                <div class="audio-subtitle">应用音量 <span class="mc-hint" id="audio-app-count"></span></div>
                <div class="audio-app-list" id="audio-app-list">
                  <div class="audio-empty">正在读取正在出声的应用…</div>
                </div>

                <div class="audio-subtitle">输出设备</div>
                <div class="audio-device-list" id="audio-output-list">
                  <div class="audio-empty">正在读取扬声器…</div>
                </div>

                <div class="audio-subtitle">输入设备</div>
                <div class="audio-device-list" id="audio-input-list">
                  <div class="audio-empty">正在读取麦克风…</div>
                </div>
                <div class="mc-hint">只切换设备与备注，不做增益、降噪。</div>
              </div>
            </section>

`;

const anchor = '            <section class="mc-section settings-group" data-settings-group="office"';
if (!s.includes(anchor)) throw new Error('office group anchor not found');
s = s.replace(anchor, audioGroup + anchor);

fs.writeFileSync(f, s);
console.log('audio moved into settings');
