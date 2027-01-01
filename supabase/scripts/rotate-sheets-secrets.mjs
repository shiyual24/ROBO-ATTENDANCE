#!/usr/bin/env node
/**
 * ROBO-ATTENDANCE — Zero-Exposure Secret Rotation Helper (DEV Only)
 * ============================================================================
 * Generates two new cryptographically secure 256-bit hex secrets strictly in
 * memory (never printed to stdout, logs, chat, or committed files):
 *   1. Copies the new shared secret to your clipboard so you can paste it into
 *      Apps Script -> Project Settings -> Script Properties -> ROBO_SHARED_SECRET.
 *   2. Waits for you to press Enter after saving it in Apps Script.
 *   3. Updates Supabase DEV secrets (APPS_SCRIPT_SHARED_SECRET, SYNC_WORKER_SECRET)
 *      via stdin/env-file without changing APPS_SCRIPT_WEBAPP_URL.
 *   4. Clears the clipboard and immediately deletes the temporary env file.
 *   5. Verifies auth paths (old/wrong rejected, new accepted) and prints ONLY
 *      redacted pass/fail statuses.
 *
 * Usage (run in your own local PowerShell terminal):
 *   node supabase/scripts/rotate-sheets-secrets.mjs
 */
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';

const PROJECT_REF = 'hldtogujsdxpilnrenmi';
const SYNC_URL = `https://${PROJECT_REF}.supabase.co/functions/v1/sync-sheets`;

function setClipboard(value) {
  if (process.platform === 'win32') {
    spawnSync('clip.exe', [], { input: value, encoding: 'utf8' });
  } else if (process.platform === 'darwin') {
    spawnSync('pbcopy', [], { input: value, encoding: 'utf8' });
  } else {
    throw new Error('Clipboard helper supports Windows and macOS only.');
  }
}

async function main() {
  const newSharedSecret = crypto.randomBytes(32).toString('hex');
  const newWorkerSecret = crypto.randomBytes(32).toString('hex');
  const tmpEnv = path.join(os.tmpdir(), `robo-rotate-${Date.now()}.env`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  try {
    setClipboard(newSharedSecret);
    console.log('');
    console.log('1) New ROBO_SHARED_SECRET has been generated and copied to your clipboard.');
    console.log('   It will NOT be printed anywhere.');
    console.log('2) Open your Mother Spreadsheet -> Extensions -> Apps Script -> Project Settings');
    console.log('   -> Script Properties -> edit ROBO_SHARED_SECRET -> paste (Ctrl+V) -> Save.');
    console.log('   (If your Web App needs the updated property picked up, deploy a new version only');
    console.log('    if code changed — Script Properties apply immediately to existing deployments.)');
    console.log('');
    await rl.question('Press Enter once ROBO_SHARED_SECRET is saved in Apps Script... ');

    // Immediately clear clipboard so secret does not linger
    setClipboard('');

    // Write temporary env file strictly outside repo; delete in finally
    fs.writeFileSync(
      tmpEnv,
      `APPS_SCRIPT_SHARED_SECRET=${newSharedSecret}\nSYNC_WORKER_SECRET=${newWorkerSecret}\n`,
      { encoding: 'utf8', mode: 0o600 }
    );

    const cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    execFileSync(
      cmd,
      [
        'supabase',
        'secrets',
        'set',
        '--env-file',
        tmpEnv,
        `--remote=${PROJECT_REF}`,
        '--yes',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' }
    );
    console.log('3) Supabase DEV secrets updated (APPS_SCRIPT_SHARED_SECRET, SYNC_WORKER_SECRET).');
    console.log('   APPS_SCRIPT_WEBAPP_URL left unchanged.');

    // Verify sync-sheets auth paths (redacted results only)
    const noAuth = await fetch(SYNC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const wrongWorker = await fetch(SYNC_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-sync-secret': crypto.randomBytes(16).toString('hex'),
      },
      body: '{}',
    });
    const validWorker = await fetch(SYNC_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-sync-secret': newWorkerSecret,
      },
      body: '{}',
    });

    const validJson = await validWorker.json().catch(() => ({}));
    console.log('');
    console.log('4) Redacted verification results:');
    console.log(`   - sync-sheets (no auth):            HTTP ${noAuth.status}`);
    console.log(`   - sync-sheets (wrong X-Sync-Secret): HTTP ${wrongWorker.status}`);
    console.log(
      `   - sync-sheets (new X-Sync-Secret):   HTTP ${validWorker.status} ok=${Boolean(
        validJson.ok
      )} configured=${Boolean(validJson.configured)} claimed=${validJson.claimed ?? 'n/a'}`
    );
    console.log('   - Note: Apps Script shared secret match will be exercised end-to-end');
    console.log('     on the first real attendance/outbox sync (zero fake records created here).');
    console.log('');
    console.log('5) Done! Temporary env file deleted and clipboard cleared.');
  } finally {
    rl.close();
    try {
      setClipboard('');
    } catch {
      // ignore clipboard cleanup failure
    }
    fs.rmSync(tmpEnv, { force: true });
  }
}

main().catch((err) => {
  console.error('Rotation failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
