/**
 * main-loader.js
 *
 * Entry point declared as "main" in package.json.
 *
 * - In development (npm start / npm run dev, or NODE_ENV=development):
 *   loads the plain, uncompiled source at electron/main.js directly,
 *   so breakpoints, stack traces and hot edits all work normally.
 *
 * - In production (packaged app built via electron-builder, after
 *   `npm run build:bytecode` has generated electron-build/main.jsc):
 *   loads the compiled V8 bytecode instead, so the main-process source
 *   is not shipped as readable JavaScript inside the asar archive.
 *
 * Do not edit electron/main.js's require paths to point at .jsc files —
 * this loader + compile-bytecode.js keep the two trees in sync
 * automatically; only this file needs to know which one to use.
 */

const path = require('path');
const fs = require('fs');

const isDev = process.env.NODE_ENV === 'development';

const compiledEntry = path.join(__dirname, 'electron-build', 'main.jsc');
const sourceEntry = path.join(__dirname, 'electron', 'main.js');

if (!isDev && fs.existsSync(compiledEntry)) {
  // Production: load compiled bytecode.
  require('bytenode');
  require(compiledEntry);
} else {
  // Development, or a production build that (unexpectedly) has no
  // compiled bytecode yet — fall back to the readable source so the
  // app still runs instead of crashing on a missing file.
  if (!isDev) {
    console.warn(
      '[main-loader] electron-build/main.jsc not found — falling back to ' +
        'electron/main.js. Run "npm run build:bytecode" before packaging.'
    );
  }
  require(sourceEntry);
}
