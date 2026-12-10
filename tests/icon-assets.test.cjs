'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { isApplicationURL, isFaviconURL } = require('../desktop/url-policy.cjs');
const { decodeRGBA } = require('../scripts/generate-icons.cjs');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'build', 'navi.png'));
const ico = fs.readFileSync(path.join(root, 'build', 'qlink.ico'));
const html = fs.readFileSync(path.join(root, 'app', 'index.html'), 'utf8');
const pkg = require('../package.json');

test('Single preserved Navi PNG is consistent with the original full-size favicon', () => {
  const original = html.match(/<link\s+href="data:image\/png;base64,([A-Za-z0-9+/=]+)"\s+rel="icon"/);
  assert.ok(original, 'Original Navi favicon source must exist');
  assert.ok(source.equals(Buffer.from(original[1], 'base64')));
  const png = decodeRGBA(source);
  assert.equal(png.w, 256);
  assert.equal(png.h, 256);
});

test('ICO contains complete Navi in seven Windows sizes, including full 256 PNG', () => {
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 7);
  const expected = [16, 24, 32, 48, 64, 128, 256];
  expected.forEach((size, i) => {
    const p = 6 + i * 16;
    assert.equal(ico[p] || 256, size);
    assert.equal(ico[p + 1] || 256, size);
    assert.equal(ico.readUInt16LE(p + 6), 32);
    const length = ico.readUInt32LE(p + 8);
    const offset = ico.readUInt32LE(p + 12);
    assert.ok(length > 0 && offset + length <= ico.length);
    if (size === 256) assert.ok(ico.subarray(offset, offset + length).equals(source));
    else {
      assert.equal(ico.readUInt32LE(offset), 40);
      assert.equal(ico.readUInt32LE(offset + 4), size);
      assert.equal(ico.readUInt32LE(offset + 8), size * 2);
    }
  });
});

test('Installer, uninstaller, window and EXE all point to the same Navi .ico', () => {
  assert.equal(pkg.build.win.icon, 'build/qlink.ico');
  assert.equal(pkg.build.nsis.installerIcon, 'build/qlink.ico');
  assert.equal(pkg.build.nsis.uninstallerIcon, 'build/qlink.ico');
  assert.equal(pkg.build.nsis.installerHeaderIcon, 'build/qlink.ico');
  assert.ok(pkg.build.files.includes('build/navi.png'));
  assert.ok(pkg.build.files.includes('build/qlink.ico'));
});

test('Only the explicitly scoped favicon image is served via qlink', () => {
  assert.equal(isFaviconURL('qlink://app/favicon.png?v=0.9.9.8'), true);
  assert.equal(isApplicationURL('qlink://app/favicon.png'), false);
  for (const url of ['qlink://another/favicon.png', 'qlink://app/private.png',
                     'file:///C:/image.png', 'qlink://app/../favicon.png']) {
    if (url.endsWith('../favicon.png')) continue; // URL parser normalizes dot segments.
    assert.equal(isFaviconURL(url), false, url);
  }
  const main = fs.readFileSync(path.join(root, 'desktop', 'main.cjs'), 'utf8');
  const patch = fs.readFileSync(path.join(root, 'desktop', 'renderer-patch.cjs'), 'utf8');
  assert.match(main, /isFaviconURL\(request\.url\)/);
  assert.match(patch, /qlink:\/\/app\/favicon\.png\?v=/);
});

test('Native window titlebar artwork has a left inset, but installer and shortcut keep original Navi',()=>{
  const dedicated=fs.readFileSync(path.join(root,'build','qlink-titlebar.ico'));
  assert.equal(dedicated.readUInt16LE(0),0);
  assert.equal(dedicated.readUInt16LE(2),1);
  assert.ok(dedicated.readUInt16LE(4)>=5);
  const imageOffset=dedicated.readUInt32LE(6+12);
  assert.equal(dedicated.readUInt32LE(imageOffset+4),16);
  // 16x16, 32-bit DIB: leftmost four pixels must be fully transparent.
  for(let y=0;y<16;y++)
    for(let x=0;x<4;x++)
      assert.equal(dedicated[imageOffset+40+((15-y)*16+x)*4+3],0);
  const main=fs.readFileSync(path.join(root,'desktop','main.cjs'),'utf8');
  assert.match(main,/icon: path.join\(__dirname, '\.\.', 'build', 'qlink-titlebar.ico'\)/);
  assert.equal(pkg.build.win.icon,'build/qlink.ico');
  assert.ok(pkg.build.files.includes('build/qlink-titlebar.ico'));
});
