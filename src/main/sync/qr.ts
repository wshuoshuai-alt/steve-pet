// 配对二维码：用零依赖的 qrcode-generator 输出 SVG，再转 data URL 给小屋面板 <img> 显示。
import qrcode from 'qrcode-generator';

export function renderQrSvg(text: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

export function renderQrDataUrl(text: string): string {
  const svg = renderQrSvg(text);
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}