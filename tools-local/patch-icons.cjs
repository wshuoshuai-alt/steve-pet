const fs = require('node:fs');
const file = 'src/renderer/dashboard/index.html';
let t = fs.readFileSync(file, 'utf8');
const pairs = [
  ['<span class="mc-slot-label">❤ 好感度</span>', '<span class="mc-slot-label"><span class="mc-ico ico-heart"></span>好感度</span>'],
  ['<span class="mc-slot-label">☺ 心情</span>', '<span class="mc-slot-label"><span class="mc-ico ico-apple"></span>心情</span>'],
  ['<span class="mc-slot-label">⛏ 今日互动</span>', '<span class="mc-slot-label"><span class="mc-ico ico-pickaxe"></span>今日互动</span>'],
  ['<span class="mc-slot-label">⌛ 陪伴时长</span>', '<span class="mc-slot-label"><span class="mc-ico ico-lantern"></span>陪伴时长</span>'],
  ['「⏰ 自定义提醒」负责日常琐事', '「自定义提醒」负责日常琐事'],
  ['<div class="mc-section-title">🎂 纪念日橱窗</div>', '<div class="mc-section-title"><span class="mc-ico ico-book"></span>纪念日橱窗</div>'],
  ['<div class="mc-section-title">⏱️ 专注陪跑</div>', '<div class="mc-section-title"><span class="mc-ico ico-shelf"></span>专注陪跑</div>'],
];
for (const [a, b] of pairs) {
  if (!t.includes(a)) throw new Error(`missing: ${a}`);
  t = t.split(a).join(b);
}
fs.writeFileSync(file, t, 'utf8');
console.log('html icons ok');
