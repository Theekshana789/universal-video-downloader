/**
 * scripts/compile-bytecode.js
 *
 * Compiles the Electron main-process source (electron/main.js and
 * electron/services/*.js) into V8 bytecode (.jsc) files using bytenode.
 * The output is written to ./electron-build, mirroring the source
 * folder structure, so all relative `require()` calls between files
 * keep working unchanged.
 *
 * Run this BEFORE `electron-builder`. It is wired up automatically via
 * the "build:bytecode" npm script (see package.json).
 *
 * Files that must NOT be compiled (e.g. preload.js, which Electron/V8
 * loads in a special sandboxed context) are copied as plain .js instead.
 */

const fs = require('fs');
const path = require('path');
const bytenode = require('bytenode');

const SRC_DIR = path.join(__dirname, '..', 'electron');
const OUT_DIR = path.join(__dirname, '..', 'electron-build');

// Files copied verbatim (not compiled) — preload scripts should stay
// plain JS for Electron's contextIsolation/sandbox loading.
const COPY_ONLY = new Set(['preload.js']);

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function clean(dir) {
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  ensureDir(dir);
}

function walk(dir, baseDir, onFile) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(baseDir, fullPath);
    if (entry.isDirectory()) {
      walk(fullPath, baseDir, onFile);
    } else {
      onFile(fullPath, relPath);
    }
  }
}

function compile() {
  if (!fs.existsSync(SRC_DIR)) {
    console.error(`[compile-bytecode] Source dir not found: ${SRC_DIR}`);
    process.exit(1);
  }

  console.log(`[compile-bytecode] Cleaning ${OUT_DIR}`);
  clean(OUT_DIR);

  let compiledCount = 0;
  let copiedCount = 0;

  walk(SRC_DIR, SRC_DIR, (fullPath, relPath) => {
    const outPath = path.join(OUT_DIR, relPath);
    ensureDir(path.dirname(outPath));

    const ext = path.extname(relPath);
    const base = path.basename(relPath);

    if (ext !== '.js') {
      // Non-JS assets (if any) — copy through untouched.
      fs.copyFileSync(fullPath, outPath);
      copiedCount++;
      return;
    }

    if (COPY_ONLY.has(base)) {
      fs.copyFileSync(fullPath, outPath);
      copiedCount++;
      console.log(`[compile-bytecode] Copied (not compiled): ${relPath}`);
      return;
    }

    const jscOutPath = outPath.replace(/\.js$/, '.jsc');
    bytenode.compileFile({
      filename: fullPath,
      output: jscOutPath,
      compileAsModule: true,
    });
    compiledCount++;
    console.log(`[compile-bytecode] Compiled: ${relPath} -> ${path.relative(OUT_DIR, jscOutPath)}`);
  });

  console.log(
    `[compile-bytecode] Done. ${compiledCount} file(s) compiled to bytecode, ${copiedCount} file(s) copied as-is.`
  );
  console.log(`[compile-bytecode] Output: ${OUT_DIR}`);
}

compile();
