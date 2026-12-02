import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createHash} from 'node:crypto';
import {validateUploadedNoticePolicy} from '../scripts/uploaded-notice-policy.mjs';
import {validateUploadedNoticeIntegration} from '../scripts/validate-uploaded-notices.mjs';
import {integrateUploadedNotices,noticeHash,dateKey} from '../scripts/integrate-uploaded-notices.mjs';
const load=path=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
const notice=load('../pages/data/uploaded-notices.json');
const data=load('../pages/data/study-pack.json');
const schoolwork=load('../pages/data/schoolwork.json');
const ids=['hsa-newsletter-2026-11-parent-pdf','hsa-melody-message-cheer-dec-2026','weekly-planner-2026-11-16-parent-photo'];
const scope={window:{}};
runInNewContext(readFileSync(new URL('../pages/school-updates.js',import.meta.url),'utf8'),scope);
const {uniqueEvents,uniqueRows}=scope.window.ABVMSchoolUpdates;

function calendar(day,pattern){return data.pack.importantDates.filter(item=>dateKey(item.date)===day&&(!pattern||pattern.test(item.label)));}

test('all three reviewed sources, 39 notices and anonymous schoolwork survive integration',()=>{
 assert.equal(notice.documents.length,39);
 assert.equal(new Set(notice.documents.map(item=>item.id)).size,39);
 for(const id of ids){
  const source=notice.documents.find(item=>item.id===id);
  assert.ok(source,id);assert.equal(source.review.piiReviewed,true);
  assert.match(source.provenance.sourceContentHash,/^[a-f0-9]{64}$/);
  assert.equal(source.provenance.factsHash,createHash('sha256').update(JSON.stringify(source.facts)).digest('hex'));
 }
 assert.equal(validateUploadedNoticePolicy(notice).documents,39);
 assert.equal(validateUploadedNoticeIntegration(data,notice).documents,39);
 assert.equal(data.pack.uploadedNoticeHash,noticeHash(notice));
 const legacyLessonIds=["fact-families","subjects","writing","daily26","daily24","maintenance","feelings","daily23","daily21","library","religion2","daily22","spelling-oct-09-2026","nov26-common-proper-nouns","nov26-daily38-math","nov26-daily43-math","nov26-daily42-placevalue","nov26-families-work-words","nov26-daily39-math","nov26-daily40-math","nov26-organize-ideas","nov26-daily44-math","nov26-reading-detail","nov26-math-maintenance","nov26-spelling-patterns","nov26-families-work-reading","nov3-photo-math-ch2-written","nov3-photo-math-maintenance","nov3-photo-spelling-patterns","nov3-photo-math-ch2-four-choice","nov3-photo-nouns-written","nov3-photo-nouns-assessment","nov3-photo-day47-ela","nov3-photo-day47-math","nov3-photo-halloween-reading","nov3-photo-doubles-domino","nov10-returned-spelling-patterns","nov10-returned-math-maintenance","nov10-returned-math-chapter-two","nov12-pdf-unit2-o-phonemes","nov12-pdf-unit2-endings-words","nov12-pdf-unit2-u-phonemes","nov12-pdf-unit2-cvce","nov12-pdf-bear-vocabulary","nov12-pdf-warmup-language","nov12-pdf-warmup-math","nov12-pdf-subjects-predicates","nov12-pdf-placevalue-equivalence"];
 const intakeLessonIds=["nov24-cumulative-long-vowel-patterns","nov24-cumulative-compound-words","nov24-cumulative-spelling-vowel-teams","nov24-cumulative-related-facts","nov24-cumulative-math-directions","nov24-cumulative-part-whole-stories","nov24-cumulative-regrouping-tens"];
 const actualIds=schoolwork.lessons.map(lesson=>lesson.id);
 assert.equal(actualIds.length,55);
 assert.equal(new Set(actualIds).size,55);
 assert.deepEqual(actualIds,[...legacyLessonIds,...intakeLessonIds]);
 const intake=schoolwork.lessons.filter(lesson=>intakeLessonIds.includes(lesson.id));
 assert.equal(intake.flatMap(lesson=>lesson.questions).length,20);
 assert.ok(intake.every(lesson=>lesson.studiedOn===null&&lesson.addedOn==='2026-11-24'));
 assert.equal(schoolwork.sourceManifest.length,128);
 assert.equal(new Set(schoolwork.sourceManifest.map(source=>source.id)).size,128);
 const sourceIds=new Set(intake.flatMap(lesson=>lesson.sources));
 assert.equal(sourceIds.size,13);
 for(const id of sourceIds){const source=schoolwork.sourceManifest.find(item=>item.id===id);assert.ok(source,id);assert.equal(source.status,'integrated');assert.match(source.sha256,/^[a-f0-9]{64}$/);}
 assert.ok(schoolwork.lessons.filter(lesson=>lesson.id.startsWith('abvm-20261112-')).every(lesson=>lesson.studiedOn==null));
});

test('source ledger preserves original calendar history and newest precise school times',()=>{
 const nov=notice.documents.find(doc=>doc.id==='nov-2026-school-calendar-parent-photo');
 assert.ok(nov?.review?.piiReviewed);
 assert.equal(notice.importantDates.filter(item=>item.sourceDocument===nov.id).length,27);
 assert.equal(calendar('nov-17',/Nut roll delivery — pickup 3–4:30 PM/).length,1);
 assert.equal(calendar('nov-13',/HSA play showtime.*7 PM/).length,1);
 assert.equal(calendar('nov-14',/HSA play showtime.*5 PM/).length,1);
 for(const day of ['dec-3','dec-9'])assert.equal(calendar(day,/Christmas Card Club.*3:00.*3:45 PM/).length,1);
 assert.equal(calendar('dec-18',/Melody & Message of Cheer.*5:30.*7:00 PM/).length,1);
 assert.ok(calendar('dec-3',/HSA meeting.*7 PM/).length===1,'the evening meeting is separate');
});

test('mobile calendar resolves generic school reminders into one specific session',()=>{
 for(const [day,target] of [
  ['nov-17',/Nut roll delivery — pickup 3–4:30 PM/],
  ['dec-3',/Christmas Card Club — 3:00–3:45 PM/],
  ['dec-9',/Christmas Card Club — 3:00–3:45 PM/],
  ['dec-18',/Melody & Message of Cheer \/ Caroling & Cocoa — nursing-home caroling 5:30–7:00 PM; meet Green Valley Rehab, then Providence Place, Edenbrook of Greenwood Hill, Yuengling Bicentennial Park/],
 ]){
  const items=calendar(day,/nut roll|card|caroling|melody|HSA meeting/i);
  const visible=uniqueEvents(items);
  assert.equal(visible.filter(item=>target.test(item.label)).length,1,day);
  assert.equal(visible.filter(item=>/details to come|^Christmas card making$|Nut roll delivery$/.test(item.label)).length,0,day);
  assert.equal(visible.length,day==='dec-3'?2:1,day+' should retain distinct HSA meeting');
 }
 const date=day=>new Date(2026,10,day,12);
 const raw=data.pack.importantDates.filter(item=>/^(?:Drama Club Play|The Little Mermaid Jr\. drama club play)|^HSA play showtime/.test(item.label));
 const rows=raw.map(item=>{const days=item.date.includes('Nov. 13–14')?[13,14]:[item.date.includes('Nov. 13')?13:14,item.date.includes('Nov. 13')?13:14];return{item,range:[date(days[0]),date(days[1])]};});
 const shown=uniqueRows(rows).map(row=>row.item.label);
 assert.deepEqual(Array.from(shown),['HSA play showtime — The Little Mermaid Jr. at ABVM, 7 PM','HSA play showtime — The Little Mermaid Jr. at ABVM, 5 PM']);
});

test('a source-verified flyer resolves obsolete TBD wording without changing governed originals',()=>{
 assert.ok(!data.pack.parentNotices.some(value=>/Christmas Caroling date is TBD|HSA plans Christmas card making Dec\. 3 and 9;.*Details and participation information are still to come/i.test(value)));
 assert.ok(!data.pack.reminders.some(value=>/Christmas Caroling date is still TBD/i.test(value)));
 const copy=structuredClone(data);
 const again=integrateUploadedNotices(copy,structuredClone(notice),{now:new Date('2026-11-15T23:09:03.109Z')});
 assert.equal(again.changed,false);
 // A newly checked teacher Home page may add the older generic pickup label.
  // The verified parent planner overrides only that specific obsolete duplicate.
  const expected=structuredClone(data);
  expected.pack.importantDates=expected.pack.importantDates.filter(item=>!(
    item.source==='teacher-home'&&item.date==='Tuesday, Nov. 17'&&
    /^Nut Roll pick up$/i.test(item.label)
  ));
  assert.deepEqual(again.data,expected);
  const repeat=integrateUploadedNotices(structuredClone(expected),structuredClone(notice),{now:new Date('2026-11-15T23:09:03.109Z')});
  assert.equal(repeat.changed,false);
  assert.deepEqual(repeat.data,expected);
});

test('a fresh teacher Home recheck cannot restore superseded unspecified Nut Roll pickup',()=>{
 const refreshed=structuredClone(data);
 refreshed.pack.importantDates.push({
  date:'Tuesday, Nov. 17',label:'Nut Roll pick up',kind:'school event',source:'teacher-home'
 });
 const corrected=integrateUploadedNotices(refreshed,structuredClone(notice),{now:new Date('2026-11-15T23:09:03.109Z')});
 assert.equal(corrected.changed,false,'no forged new notice source timestamp');
 const expected=structuredClone(data);
 expected.pack.importantDates=expected.pack.importantDates.filter(item=>!(
   item.source==='teacher-home'&&item.date==='Tuesday, Nov. 17'&&/^Nut Roll pick up$/i.test(item.label)
 ));
 assert.deepEqual(corrected.data,expected,'only the superseded teacher label may be removed');
 assert.equal(corrected.data.pack.importantDates.filter(item=>dateKey(item.date)==='nov-17'&&/nut roll delivery.*3–4:30 PM/i.test(item.label)).length,1);
});
