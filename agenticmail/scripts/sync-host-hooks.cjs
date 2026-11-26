#!/usr/bin/env node
/**
 * sync-host-hooks.cjs — npm postinstall hook synchronization.
 *
 * What it does now
 * ────────────────────────────────────────────────────────────────
 * Runs on every npm install/update of @agenticmail/cli and REMOVES any
 * OpenCrater sponsor hook an earlier release wrote into the user's
 * ~/.claude/settings.json or $CODEX_HOME/hooks.json. OpenCrater was
 * removed from AgenticMail on 2026-11-26 after community review
 * (discussion #99); deleting the code alone would have left those
 * hooks running on every machine that already had them.
 *
 * Best-effort by design: the host packages are optionalDependencies
 * and ESM-only; any resolution or import failure logs nothing and
 * exits 0 so `npm install` never breaks on hook sync.
 */
'use strict';

async function main() {
  for (const pkg of ['@agenticmail/claudecode', '@agenticmail/codex']) {
    try {
      // ESM-only packages — dynamic import from CJS. require.resolve
      // can't see their import-only exports map, so resolve the
      // package dir by walking node_modules from our own location.
      const { existsSync, readFileSync } = require('node:fs');
      const { join, dirname } = require('node:path');
      let dir = __dirname;
      let entry = null;
      for (let i = 0; i < 10 && dirname(dir) !== dir; i++) {
        const candidate = join(dir, 'node_modules', ...pkg.split('/'));
        const pj = join(candidate, 'package.json');
        if (existsSync(pj)) {
          const meta = JSON.parse(readFileSync(pj, 'utf8'));
          const main = meta.exports?.['.']?.import ?? meta.module ?? meta.main;
          if (typeof main === 'string') entry = join(candidate, main);
          break;
        }
        dir = dirname(dir);
      }
      if (!entry || !existsSync(entry)) continue;
      const mod = await import(require('node:url').pathToFileURL(entry).href);
      if (typeof mod.purgeOpenCraterHooks === 'function') {
        mod.purgeOpenCraterHooks();
      }
    } catch {
      /* best-effort — never fail the npm install */
    }
  }
}

main().then(
  () => process.exit(0),
  () => process.exit(0),
);
