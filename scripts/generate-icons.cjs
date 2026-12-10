'use strict';
// Build every Windows icon size from the one unmodified, square Navi PNG.
// No cropping, logo extraction, external image tool or runtime dependency.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const source = path.join(__dirname, '..', 'build', 'navi.png');
const target = path.join(__dirname, '..', 'build', 'qlink.ico');
const titlebarTarget = path.join(__dirname, '..', 'build', 'qlink-titlebar.ico');

function decodeRGBA(png) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!png.subarray(0, 8).equals(sig)) throw new Error('Navi icon is not a PNG');
  let w = 0, h = 0, depth = 0, type = 0, interlace = 0;
  const idat = [];
  let pos = 8;
  while (pos < png.length) {
    const len = png.readUInt32BE(pos);
    const tag = png.toString('ascii', pos + 4, pos + 8);
    if (pos + len + 12 > png.length) throw new Error('Invalid PNG chunk');
    const data = png.subarray(pos + 8, pos + 8 + len);
    if (tag === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      depth = data[8]; type = data[9]; interlace = data[12];
    }
    if (tag === 'IDAT') idat.push(data);
    pos += len + 12;
    if (tag === 'IEND') break;
  }
  if (!w || !h || w !== h || depth !== 8 || type !== 6 || interlace !== 0) {
    throw new Error('Expected complete square 8-bit RGBA noninterlaced Navi PNG');
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * 4;
  const result = Buffer.alloc(stride * h);
  let k = 0;
  const paeth = (a, b, c) => {
    const p = a + b - c, da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
    return da <= db && da <= dc ? a : db <= dc ? b : c;
  };
  for (let y = 0; y < h; y++) {
    const filter = raw[k++];
    if (filter > 4) throw new Error('Unsupported PNG filter');
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? result[row + x - 4] : 0;
      const b = y ? result[row - stride + x] : 0;
      const c = y && x >= 4 ? result[row - stride + x - 4] : 0;
      const p = filter === 0 ? 0 : filter === 1 ? a :
        filter === 2 ? b : filter === 3 ? Math.floor((a + b) / 2) : paeth(a, b, c);
      result[row + x] = (raw[k++] + p) & 255;
    }
  }
  return { w, h, pixels: result };
}

function makeBitmapIcon(src, n, insetLeft = 0) {
  // 32-bit bottom-up DIB with an AND transparency mask for classic Windows
  // explorer, shortcuts, NSIS setup/uninstaller and small taskbar sizes.
  const maskStride = Math.ceil(n / 32) * 4;
  const xorBytes = n * n * 4, maskBytes = maskStride * n;
  const out = Buffer.alloc(40 + xorBytes + maskBytes);
  out.writeUInt32LE(40, 0);             // BITMAPINFOHEADER
  out.writeInt32LE(n, 4);
  out.writeInt32LE(n * 2, 8);          // height includes XOR and AND planes
  out.writeUInt16LE(1, 12);
  out.writeUInt16LE(32, 14);
  out.writeUInt32LE(0, 16);           // BI_RGB
  out.writeUInt32LE(xorBytes + maskBytes, 20);
  // The native Windows titlebar positions its own 16–24 px icon at x=0.
  // Inset the *artwork*, not the OS frame, preserving its aspect ratio.
  const drawn = n - insetLeft, radius = src.w / drawn;
  const insetTop = Math.floor(insetLeft / 2);
  // Average premultiplied colors over the entire source pixel footprint;
  // this preserves small cyan glow details without dark transparent fringes.
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if(x < insetLeft || y < insetTop || y >= insetTop+drawn) {
        const mask=40+xorBytes+(n-1-y)*maskStride+(x>>3);
        out[mask] |= 0x80>>(x&7);
        continue;
      }
      const x0 = (x-insetLeft)*radius, y0 = (y-insetTop)*radius;
      const x1 = (x + 1 - insetLeft) * radius, y1 = (y + 1 - insetTop) * radius;
      let alpha = 0, r = 0, g = 0, b = 0, area = 0;
      for (let sy = Math.floor(y0); sy < Math.ceil(y1); sy++) {
        for (let sx = Math.floor(x0); sx < Math.ceil(x1); sx++) {
          const a = Math.max(0, Math.min(sx + 1, x1) - Math.max(sx, x0)) *
                    Math.max(0, Math.min(sy + 1, y1) - Math.max(sy, y0));
          if (!a) continue;
          const p = (sy * src.w + sx) * 4;
          const opacity = src.pixels[p + 3] / 255;
          alpha += opacity * a;
          r += src.pixels[p] * opacity * a;
          g += src.pixels[p + 1] * opacity * a;
          b += src.pixels[p + 2] * opacity * a;
          area += a;
        }
      }
      const o = 40 + ((n - 1 - y) * n + x) * 4;
      out[o] = alpha ? Math.round(b / alpha) : 0;
      out[o + 1] = alpha ? Math.round(g / alpha) : 0;
      out[o + 2] = alpha ? Math.round(r / alpha) : 0;
      out[o + 3] = Math.round(255 * alpha / area);
      if (out[o + 3] < 16) {
        const mask = 40 + xorBytes + (n - 1 - y) * maskStride + (x >> 3);
        out[mask] |= 0x80 >> (x & 7);
      }
    }
  }
  return out;
}

function packIco(sizes,images) {
  const ico=Buffer.alloc(6+16*sizes.length+
    images.reduce((sum,b)=>sum+b.length,0));
  ico.writeUInt16LE(0,0);ico.writeUInt16LE(1,2);
  ico.writeUInt16LE(sizes.length,4);
  let offset=6+16*sizes.length;
  sizes.forEach((size,i)=>{
    const p=6+i*16;
    ico[p]=size===256?0:size;
    ico[p+1]=size===256?0:size;
    ico.writeUInt16LE(1,p+4);
    ico.writeUInt16LE(32,p+6);
    ico.writeUInt32LE(images[i].length,p+8);
    ico.writeUInt32LE(offset,p+12);
    images[i].copy(ico,offset);
    offset+=images[i].length;
  });
  return ico;
}

function build() {
  const png = fs.readFileSync(source);
  const src = decodeRGBA(png);
  if (src.w !== 256 || src.h !== 256) throw new Error('Expected 256px preserved Navi source');
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const images = sizes.map(s => s === 256 ? png : makeBitmapIcon(src, s));
  fs.writeFileSync(target, packIco(sizes,images));
  // Only for the small titlebar symbol in the main native Windows window.
  // Leave the EXE, installer, favicon and shortcut icon unchanged.
  const titleSizes=[16,24,32,48,64,128];
  const titleImages=titleSizes.map(size =>
    makeBitmapIcon(src,size,Math.max(4,Math.round(size*.25))));
  fs.writeFileSync(titlebarTarget,packIco(titleSizes,titleImages));
  console.log('Generated Navi Windows icons:', sizes.join('/'),
    'px; native titlebar artwork inset');
}
if (require.main === module) build();
module.exports = { decodeRGBA, makeBitmapIcon, build };
