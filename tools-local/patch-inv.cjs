const fs = require('node:fs');

function patch(file, replacements) {
  let text = fs.readFileSync(file, 'utf8');
  for (const [from, to] of replacements) {
    if (!text.includes(from)) throw new Error(`missing in ${file}: ${from.slice(0, 60)}`);
    text = text.split(from).join(to);
  }
  fs.writeFileSync(file, text, 'utf8');
}

patch('src/renderer/dashboard/index.html', [
  ['<canvas class="inv-portrait" id="inv-portrait" width="80" height="160"', '<canvas class="inv-portrait" id="inv-portrait" width="96" height="192"'],
]);

patch('src/renderer/dashboard/serenity.css', [
  ['body.serenity-ui .inv-head {\n  left: 58px;\n  top: 3px;\n  width: 92px;\n  height: 162px;\n}', 'body.serenity-ui .inv-head {\n  left: 56px;\n  top: 2px;\n  width: 100px;\n  height: 196px;\n}'],
  ['body.serenity-ui .inv-portrait {\n  width: 80px;\n  height: 160px;', 'body.serenity-ui .inv-portrait {\n  width: 96px;\n  height: 192px;'],
  ['linear-gradient(180deg, #fbf0da 0 166px, #f2ddb8 166px 100%),', 'linear-gradient(180deg, #fbf0da 0 198px, #f2ddb8 198px 100%),'],
  ['body.serenity-ui .inventory-panel {\n  width: 352px;\n  height: 332px;', 'body.serenity-ui .inventory-panel {\n  width: 352px;\n  height: 364px;'],
]);

console.log('patched');
