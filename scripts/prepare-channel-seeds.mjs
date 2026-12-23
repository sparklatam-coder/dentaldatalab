import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadAssetInventory,channelPage} from './clinic-assets.mjs';

// Seeds for scripts/collect-channel-observations.py: the public channel pages (Naver blog, YouTube,
// Kakao channel) that a clinic's own verified homepage links to, or that the public record registers.
// Candidates found only by search are left out: their owner is unconfirmed, so their counts could
// describe someone else's channel. Instagram is left out because its robots.txt disallows all crawlers.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const CHANNEL_KINDS=['naverBlog','youtube','kakaoChannel'];
export const CONFIRMED_OWNERSHIP=new Set(['official','linked','registered']);

export function buildChannelSeeds(records){
  const seeds=new Map();
  for(const r of records)for(const a of r.assets??[]){
    if(!CHANNEL_KINDS.includes(a.kind)||!CONFIRMED_OWNERSHIP.has(a.ownership))continue;
    const page=channelPage(a.kind,a.url);if(!page)continue;
    if(!seeds.has(page.key))seeds.set(page.key,{key:page.key,kind:a.kind,fetchUrl:page.fetchUrl,assetUrls:[],clinicIds:[]});
    const seed=seeds.get(page.key);
    if(!seed.assetUrls.includes(a.url))seed.assetUrls.push(a.url);
    if(!seed.clinicIds.includes(r.clinicId))seed.clinicIds.push(r.clinicId);
  }
  return [...seeds.values()].sort((a,b)=>a.key.localeCompare(b.key));
}

if(import.meta.url===`file://${process.argv[1]}`){
  const data=JSON.parse(fs.readFileSync(path.join(root,'data/clinics.json'),'utf8'));
  const seeds=buildChannelSeeds(loadAssetInventory(root,data).records);
  const out=path.join(root,'data/research/channel-seeds.json');
  fs.mkdirSync(path.dirname(out),{recursive:true});
  fs.writeFileSync(out,JSON.stringify({generatedAt:new Date().toISOString(),kinds:CHANNEL_KINDS,ownership:[...CONFIRMED_OWNERSHIP],seeds},null,1)+'\n');
  const count=k=>seeds.filter(s=>s.kind===k).length;
  console.log(`seeds ${seeds.length}: `+CHANNEL_KINDS.map(k=>`${k} ${count(k)}`).join(' · ')+` → ${path.relative(root,out)}`);
}
