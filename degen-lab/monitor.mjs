#!/usr/bin/env node
// Local paper-only monitor. It never touches a wallet or sends a transaction.
import {spawnSync} from 'node:child_process';
import {appendFileSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';

const ROOT = import.meta.dirname;
const cycles = Math.max(1, Math.min(24, Number(process.argv[2]) || 3));
const intervalMs = Math.max(30, Math.min(600, Number(process.argv[3]) || 120)) * 1000;
const logPath = join(ROOT, 'out', 'monitor.log');
mkdirSync(join(ROOT, 'out'), {recursive: true});

for (let cycle = 1; cycle <= cycles; cycle += 1) {
  const started = new Date().toISOString();
  const scan = spawnSync(process.execPath, [join(ROOT, 'scan.mjs'), '12'], {cwd: ROOT, encoding: 'utf8'});
  const paper = spawnSync(process.execPath, [join(ROOT, 'paper.mjs')], {cwd: ROOT, encoding: 'utf8'});
  const line = `[${started}] cycle=${cycle} scan=${scan.status} paper=${paper.status}\n${(scan.stdout || '').split('\n').slice(0, 4).join('\n')}\n${(paper.stdout || '').split('\n').slice(0, 6).join('\n')}\n`;
  appendFileSync(logPath, line + '\n');
  process.stdout.write(line);
  if (cycle < cycles) await new Promise(resolve => setTimeout(resolve, intervalMs));
}
console.log('monitor complete:', logPath);
