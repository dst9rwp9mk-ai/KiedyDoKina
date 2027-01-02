#!/usr/bin/env node
// Codzienne odświeżanie danych: instaluje / usuwa zadanie launchd (macOS).
//   npm run schedule:install [-- 6:30]   npm run schedule:uninstall   npm run schedule:status
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LABEL = 'pl.kiedy-do-kina.scrape';
const PLIST = path.join(os.homedir(), 'Library/LaunchAgents', `${LABEL}.plist`);
const LOG = path.join(ROOT, 'data/logs/scrape.log');
const [cmd = 'status', time = '15:05'] = process.argv.slice(2);
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const launchctl = (...args) => {
  try {
    return execFileSync('launchctl', args, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  } catch (err) {
    return err.stderr?.toString() || '';
  }
};

if (process.platform !== 'darwin') {
  const [h, m] = time.split(':');
  console.log(`To polecenie obsługuje launchd (macOS). Na innym systemie dodaj do crontaba:\n${+m || 0} ${+h} * * * cd ${ROOT} && ${process.execPath} scripts/scrape.mjs >> data/logs/scrape.log 2>&1`);
  process.exit(0);
}

if (cmd === 'install') {
  const [h, m = '0'] = time.split(':');
  if (!(+h >= 0 && +h < 24 && +m >= 0 && +m < 60)) throw new Error(`Zła godzina: ${time} (podaj np. 6:30)`);
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.mkdirSync(path.dirname(PLIST), { recursive: true });
  fs.writeFileSync(
    PLIST,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(process.execPath)}</string>
    <string>${xml(path.join(ROOT, 'scripts/scrape.mjs'))}</string>
  </array>
  <key>WorkingDirectory</key><string>${xml(ROOT)}</string>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>${+h}</integer><key>Minute</key><integer>${+m}</integer></dict>
  <key>StandardOutPath</key><string>${xml(LOG)}</string>
  <key>StandardErrorPath</key><string>${xml(LOG)}</string>
  <key>ProcessType</key><string>Background</string>
</dict>
</plist>
`,
  );
  launchctl('unload', PLIST);
  launchctl('load', PLIST);
  console.log(`✔ Zadanie ${LABEL} zainstalowane – codziennie o ${h}:${String(m).padStart(2, '0')} (uśpiony Mac nadrobi po wybudzeniu).\n  plik: ${PLIST}\n  log:  ${LOG}`);
} else if (cmd === 'uninstall') {
  launchctl('unload', PLIST);
  fs.rmSync(PLIST, { force: true });
  console.log(`✔ Zadanie ${LABEL} usunięte.`);
} else {
  const on = fs.existsSync(PLIST) && launchctl('list').includes(LABEL);
  console.log(on ? `Zadanie ${LABEL} jest aktywne (${PLIST}).` : `Zadanie ${LABEL} nie jest zainstalowane – uruchom: npm run schedule:install`);
  if (fs.existsSync(LOG)) console.log(`Ostatnie wpisy logu:\n${fs.readFileSync(LOG, 'utf8').trim().split('\n').slice(-6).join('\n')}`);
}
