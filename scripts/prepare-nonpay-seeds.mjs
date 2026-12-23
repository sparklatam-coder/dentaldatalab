#!/usr/bin/env node
// The institutions scripts/collect-nonpay-prices.py asks HIRA's 비급여 API about: every 치과병원 (종별코드 41), with the
// 암호화요양기호 the API takes as `ykiho`. The key is not in data/clinics.json (the id is its hash), so it is read back
// from the quarterly HIRA archive the site was built from (snapshots/hira/, or --zip). The archive's SHA-256 must be
// the one data/source-manifest.json records. Writes data/research/nonpay-seeds.json (gitignored, rebuilt on each run).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {readZip, findFile, csvObjects, clinicId} from './import-hira.mjs';
import {isHospitalLevel} from './nonpay.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Seeds [{id, ykiho, name}] for the 치과병원 records, sorted by id; throws for a record the archive lacks. */
export function buildNonpaySeeds(clinics, keyOf) {
  const seeds = [];
  for (const c of clinics) {
    if (!isHospitalLevel(c)) continue;
    const ykiho = keyOf.get(c.id);
    if (!ykiho) throw new Error(`nonpay seeds: no 암호화요양기호 for ${c.id} in the archive`);
    seeds.push({id: c.id, ykiho, name: c.name});
  }
  return seeds.sort((a, b) => a.id.localeCompare(b.id));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'data/source-manifest.json'), 'utf8'));
  const zipFile = path.resolve(opt('--zip', path.join(root, 'snapshots/hira', manifest.archive.fileName ?? 'hira_hospital_pharmacy_20260930.zip')));
  const sha = crypto.createHash('sha256').update(fs.readFileSync(zipFile)).digest('hex');
  if (sha !== manifest.archive.sha256) throw new Error(`nonpay seeds: ${zipFile} is not the archive data/clinics.json was built from`);
  const {clinics} = JSON.parse(fs.readFileSync(path.join(root, 'data/clinics.json'), 'utf8'));
  const z = readZip(zipFile), base = findFile(z.names, '병원정보서비스');
  const rows = csvObjects(new TextDecoder('euc-kr').decode(z.read(base)), base, ['암호화요양기호']);
  const keyOf = new Map(rows.map(r => [clinicId(r['암호화요양기호']), r['암호화요양기호']]));
  const seeds = buildNonpaySeeds(clinics, keyOf);
  const out = path.join(root, 'data/research/nonpay-seeds.json');
  fs.mkdirSync(path.dirname(out), {recursive: true});
  fs.writeFileSync(out, JSON.stringify({builtAt: new Date().toISOString(), archive: path.basename(zipFile), seeds}) + '\n');
  console.log(`${seeds.length} 치과병원 of ${clinics.length} institutions`);
}
