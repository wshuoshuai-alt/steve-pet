import sharp from "sharp";
const names = process.argv.slice(2);
const cols = 4, cell = 200;
const rows = Math.ceil(names.length / cols);
await sharp({ create: { width: cols*cell, height: rows*cell, channels: 4, background: { r: 24, g: 26, b: 32, alpha: 1 } } })
  .composite(await Promise.all(names.map(async (n, i) => ({
    input: await sharp(n).resize(cell, cell, { fit: "contain", background: { r:0,g:0,b:0,alpha:0 } }).toBuffer(),
    left: (i % cols) * cell, top: Math.floor(i / cols) * cell,
  }))))
  .png().toFile("C:/temp/sheet.png");
console.log("sheet ok", names.length);
