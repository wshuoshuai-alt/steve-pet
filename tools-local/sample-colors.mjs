import sharp from "sharp";
const file = "src/assets/pet/core-ip.png";
const { data, info } = await sharp(file).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height;
const px = (x,y) => { const i=(y*W+x)*4; return [data[i],data[i+1],data[i+2],data[i+3]]; };
// find bbox of opaque pixels
let x0=W,y0=H,x1=0,y1=0;
for (let y=0;y<H;y++) for (let x=0;x<W;x++) if (data[(y*W+x)*4+3] > 8) { if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y; }
console.log("bbox", x0, y0, x1, y1, "size", x1-x0+1, y1-y0+1, "img", W, H);
const hex = (c)=> '#'+c.slice(0,3).map(v=>v.toString(16).padStart(2,'0')).join('');
const sample = (label, fx, fy) => { const x=Math.round(x0+(x1-x0)*fx), y=Math.round(y0+(y1-y0)*fy); console.log(label, hex(px(x,y))); };
sample("hair-top", 0.5, 0.05);
sample("hair-side", 0.12, 0.15);
sample("face", 0.5, 0.22);
sample("beard", 0.5, 0.33);
sample("shirt", 0.5, 0.55);
sample("shirt-dark", 0.25, 0.55);
sample("arm-skin", 0.08, 0.55);
sample("pants", 0.5, 0.85);
sample("shoe", 0.5, 0.98);
