const fs = require('node:fs');
const f = 'src/renderer/dashboard/index.html';
let t = fs.readFileSync(f, 'utf8');
const pairs = [
  ['<button class="theme-chip active" data-theme="garden"><i style="background:linear-gradient(135deg,#e5cfa8,#7d5129)"></i>日间花园</button>', '<button class="theme-chip active" data-theme="garden"><i class="chip-ico chip-garden"></i>日间花园</button>'],
  ['<button class="theme-chip" data-theme="sakura"><i style="background:linear-gradient(135deg,#f3dcdd,#a76a74)"></i>樱花小铺</button>', '<button class="theme-chip" data-theme="sakura"><i class="chip-ico chip-sakura"></i>樱花小铺</button>'],
  ['<button class="theme-chip" data-theme="ocean"><i style="background:linear-gradient(135deg,#dcebe9,#3f6f70)"></i>海盐屋</button>', '<button class="theme-chip" data-theme="ocean"><i class="chip-ico chip-ocean"></i>海盐屋</button>'],
  ['<button class="theme-chip" data-theme="forest"><i style="background:linear-gradient(135deg,#e1e9cf,#4f6132)"></i>林地木屋</button>', '<button class="theme-chip" data-theme="forest"><i class="chip-ico chip-forest"></i>林地木屋</button>'],
];
for (const [a, b] of pairs) {
  if (!t.includes(a)) throw new Error(`missing ${a}`);
  t = t.split(a).join(b);
}
fs.writeFileSync(f, t, 'utf8');
console.log('chips ok');
