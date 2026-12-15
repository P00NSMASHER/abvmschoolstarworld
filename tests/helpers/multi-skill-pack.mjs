import {readFileSync} from 'node:fs';
import {buildRuntimePack} from '../../scripts/build-runtime-pack.mjs';

// These UI scenarios exercise three or four distinct saved learning states.
// Use actual live skills when possible. When the weekly bank is smaller, use
// the existing public historical snapshot in the isolated test browser only.
export async function progressSkills(page,count) {
  let envelope=await (await page.request.get('/data/study-pack.json')).json();
  if(envelope.pack.contentPipeline.skills.length<count){
    envelope=JSON.parse(readFileSync(new URL('../fixtures/abvm-source-snapshot-2026-11-09.json',import.meta.url),'utf8'));
    const runtime=buildRuntimePack(envelope);
    await page.route('**/data/study-pack.json*',route=>route.fulfill({json:envelope}));
    await page.route('**/data/study-pack-runtime.json*',route=>route.fulfill({json:runtime}));
  }
  return envelope.pack.contentPipeline.skills.slice(0,count).map(row=>({id:row.id,label:row.label||row.id}));
}
