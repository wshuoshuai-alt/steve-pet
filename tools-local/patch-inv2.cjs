const fs = require('node:fs');
function patch(file, pairs) {
  let t = fs.readFileSync(file, 'utf8');
  for (const [a, b] of pairs) {
    if (!t.includes(a)) throw new Error(`missing in ${file}: ${a.slice(0, 50)}`);
    t = t.split(a).join(b);
  }
  fs.writeFileSync(file, t, 'utf8');
}
patch('src/renderer/dashboard/index.html', [
  ['<canvas class="inv-portrait" id="inv-portrait" width="96" height="192"', '<canvas class="inv-portrait" id="inv-portrait" width="176" height="352"'],
]);
patch('src/renderer/dashboard/serenity.css', [
  ['body.serenity-ui .inv-head {\n  left: 56px;\n  top: 2px;\n  width: 100px;\n  height: 196px;\n}', 'body.serenity-ui .inv-head {\n  left: 60px;\n  top: 2px;\n  width: 88px;\n  height: 176px;\n}'],
  ['body.serenity-ui .inv-portrait {\n  width: 96px;\n  height: 192px;', 'body.serenity-ui .inv-portrait {\n  width: 88px;\n  height: 176px;'],
]);
console.log('ok');
