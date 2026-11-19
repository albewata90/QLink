'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const expected = require('../app/source-manifest.json');
const bytes = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'));
const actual = crypto.createHash('sha256').update(bytes).digest('hex');
if (actual !== expected.sha256) {
  console.error('HTML changed unexpectedly! Expected:', expected.sha256, 'Actual:', actual);
  process.exitCode = 1;
} else {
  console.log(`QLink HTML preserved byte-for-byte: ${actual}`);
}
