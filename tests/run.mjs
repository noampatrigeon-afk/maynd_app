#!/usr/bin/env node
/** Lance toutes les suites et agrège les résultats. */
import { readdirSync } from 'fs';
import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

/* fileURLToPath et process.execPath : marche aussi sous Windows, même sans node dans le PATH. */
const dir = path.dirname(fileURLToPath(import.meta.url));
const files = readdirSync(dir).filter(f => f.endsWith('.mjs') && f !== 'run.mjs').sort();
let total = 0, failed = 0, suites = 0;

for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(dir, f)], { encoding: 'utf8' });
  const out = r.stdout || '';
  const m = out.match(/(\d+) réussis, (\d+) échoués/) || out.match(/(\d+) réussis, (\d+) échoués/);
  const p = m ? +m[1] : 0, e = m ? +m[2] : 0;
  const processFailed = r.status !== 0;
  total += p; failed += e + (processFailed && e === 0 ? 1 : 0); suites++;
  const label = f.replace('.mjs', '');
  console.log(`${e === 0 && !processFailed ? '  OK  ' : ' ÉCHEC'}  ${label.padEnd(38)} ${String(p).padStart(3)} vérifications${e ? `, ${e} échouées` : ''}`);
  if (e) console.log(out.split('\n').filter(l => l.includes('✗')).join('\n'));
  if (processFailed && !e) console.log((r.stderr || out).trim());
}
console.log(`\n${suites} suites — ${total} vérifications, ${failed} échec${failed > 1 ? 's' : ''}`);
process.exit(failed ? 1 : 0);
