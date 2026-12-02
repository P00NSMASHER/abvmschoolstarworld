import {readFileSync} from 'node:fs';

// These visual tests freeze the calendar in early October. Use checked October
// test events from the retained source, not an assumption that production will
// keep past teacher events after its history window. Preserve all other live
// school notices and menu data in the intercepted browser response.
const snapshot=JSON.parse(readFileSync(new URL(
  '../fixtures/abvm-source-snapshot-2026-11-09.json',import.meta.url),'utf8'));
const scope=row=>row.source==='teacher-tests'&&/\bOct\. (?:7|9|15)$/.test(row.date);
const records=snapshot.pack.importantDates.filter(scope);
if(records.length!==5)throw new Error('Historical October test evidence is incomplete');
export async function installHistoricalCalendarTests(page){
  await page.route('**/data/study-pack*.json*',async route=>{
    const response=await route.fetch();
    const envelope=await response.json();
    envelope.pack.importantDates=[
      ...envelope.pack.importantDates.filter(row=>!scope(row)),...records
    ];
    await route.fulfill({response,json:envelope});
  });
}
