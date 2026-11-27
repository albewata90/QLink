'use strict';

const APP_URL = 'qlink://app/index.html';

function isApplicationOrigin(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'qlink:' && u.hostname === 'app';
  } catch { return false; }
}

function isApplicationURL(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'qlink:' && u.hostname === 'app' && (u.pathname === '/' || u.pathname === '/index.html');
  } catch { return false; }
}

function isFaviconURL(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'qlink:' && u.hostname === 'app' &&
      u.pathname === '/favicon.png';
  } catch { return false; }
}

function isOutputPopup(raw, frameName) {
  // Existing QLink uses window.open('', 'stagecueOutput', features)
  // then writes the visual output document from the opener.
  return (raw === 'about:blank' || raw === '') && frameName === 'stagecueOutput';
}

module.exports = { APP_URL, isApplicationURL, isApplicationOrigin, isOutputPopup, isFaviconURL };
