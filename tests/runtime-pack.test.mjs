import {correctOriginalQuestion} from '../scripts/question-corrections.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {buildRuntimePack,RUNTIME_QUESTION_FIELDS,runtimePackJson} from "../scripts/build-runtime-pack.mjs";
import {religionChapterScopes} from "../pages/study-hub-core.mjs";

const source=JSON.parse(fs.readFileSync("pages/data/study-pack.json","utf8"));
const runtime=buildRuntimePack(source);
 // Fixed, published original teacher-scope snapshot for historical Chapter 3
 // regression checks. Live pack assertions above and source-withdrawal
 // assertions elsewhere still run against regenerated teacher data.
 const historicalSource=JSON.parse(fs.readFileSync(
   new URL('./fixtures/abvm-source-snapshot-2026-11-09.json',import.meta.url),'utf8'));
 const historicalRuntime=buildRuntimePack(historicalSource);

test("runtime pack preserves live data and strips audit-only question metadata",()=>{
  assert.equal(runtime.pack.sourceHash,source.pack.sourceHash);
  assert.equal(runtime.pack.sourceSufficient,true);
  assert.deepEqual(runtime.pack.importantDates,source.pack.importantDates);
  assert.deepEqual(runtime.pack.homework,source.pack.homework);
  assert.deepEqual(runtime.pack.subjects,source.pack.subjects);
  assert.deepEqual(
    runtime.pack.contentPipeline.skills.map(({noteTopics,...skill})=>skill),
    source.pack.contentPipeline.skills.map(({sourceLineage,evidenceContract,...skill})=>skill),
    "runtime skill labels, notes, standards and other study fields must remain unchanged"
  );
  assert.equal(runtime.pack.contentPipeline.questions.length,source.pack.contentPipeline.questions.length);

  const forbidden=[
    "sourceLineage","evidenceContract","rubric","generatorVersion","provenance","templateId",
    "cognitiveDemand","sourceEvidence","sourceMode","supportType","assessedSkillIds","presentationFingerprint",
    "sourceFact","contentFingerprint"
  ];
  for(const question of runtime.pack.contentPipeline.questions){
    for(const field of Object.keys(question))assert.ok(RUNTIME_QUESTION_FIELDS.includes(field),"unexpected runtime question field: "+field);
    for(const field of forbidden)assert.equal(Object.hasOwn(question,field),false,"audit-only field leaked: "+field);
    assert.equal(Array.isArray(question.choices),true);
    assert.ok(question.choiceDiagnostics&&typeof question.choiceDiagnostics==="object");
  }

  const fullBytes=Buffer.byteLength(JSON.stringify(source),"utf8");
  const runtimeBytes=Buffer.byteLength(runtimePackJson(source),"utf8");
  assert.ok(runtimeBytes<fullBytes*.7,{fullBytes,runtimeBytes});
});


test("runtime omits duplicate governance indexes without losing school content or source evidence",()=>{
  const full=structuredClone(source);
  const onPhone=buildRuntimePack(full);
  assert.ok(full.uploadedNotices?.documents?.length,"full reviewed notices are required");
  assert.ok(Array.isArray(full.pack.contentPipeline.coverage),"full coverage audit is required");
  assert.deepEqual(onPhone.pack.importantDates,full.pack.importantDates,"all dated events remain intact");
  assert.deepEqual(onPhone.pack.subjects,full.pack.subjects,"notes and teacher topics remain intact");
  assert.deepEqual(onPhone.sourcePages,full.sourcePages,"teacher source identities remain intact");
  assert.equal(Object.hasOwn(onPhone,"uploadedNotices"),false,"do not duplicate intake manifest on a phone");
  assert.equal(Object.hasOwn(onPhone.pack,"uploadedNoticeTopics"),false,"intake-only topic index is not needed on a phone");
  assert.equal(Object.hasOwn(onPhone,"syncPolicy"),false,"scheduler configuration stays in the full certified pack");
  assert.ok(full.pack.uploadedNoticeTopics&&full.syncPolicy,"certified source keeps both bookkeeping fields");
  assert.deepEqual(onPhone.pack.uploadedNoticeHash,full.pack.uploadedNoticeHash);
  assert.deepEqual(onPhone.pack.sourceAdjudication,full.pack.sourceAdjudication);
  assert.deepEqual(onPhone.pack.reminders,full.pack.reminders);
  assert.deepEqual(onPhone.pack.parentNotices,full.pack.parentNotices);
  for(const key of ["coverage","qa","sourcePolicy","studyNotesBySubject"]){
    assert.equal(Object.hasOwn(onPhone.pack.contentPipeline,key),false,"runtime leaked audit-only field: "+key);
    assert.ok(Object.hasOwn(full.pack.contentPipeline,key),"full certified pack lost audit field: "+key);
  }
  assert.deepEqual(full,source,"building the runtime must not mutate the certified source");
});

test("runtime pack compacts provenance while retaining governed or explicitly corrected item identity",()=>{
  const sourceById=new Map(source.pack.contentPipeline.questions.map(correctOriginalQuestion).map(question=>[question.id,question]));
  assert.ok(source.pack.contentPipeline.questions.some(question=>Object.hasOwn(question,"sourceFact")),"full governed pack must retain source facts");
  assert.ok(source.pack.contentPipeline.questions.some(question=>Object.hasOwn(question,"contentFingerprint")),"full governed pack must retain content fingerprints");
  for(const question of runtime.pack.contentPipeline.questions){
    const full=sourceById.get(question.id);
    assert.ok(full,"runtime question must correspond to governed source question: "+question.id);
    assert.equal(Object.hasOwn(question,"sourceFact"),false,"runtime must not duplicate full-pack source fact");
    assert.equal(Object.hasOwn(question,"contentFingerprint"),false,"runtime must not duplicate full-pack content fingerprint");
    const stable=full.variantFingerprint||full.contentFingerprint;
    if(stable)assert.equal(question.variantFingerprint,stable,"stable runtime item identity changed: "+question.id);
  }
});

test("real runtime pack retains only 18 source-verified Chapter 3 identifiers, not teacher evidence",()=>{
  const source=historicalSource,runtime=historicalRuntime;
  const all=source.pack.contentPipeline.questions;
  const expected=all.filter(q=>religionChapterScopes(q).includes(3)).map(q=>q.id).sort();
  const encoded=runtime.pack.contentPipeline.questions.filter(q=>
    Array.isArray(q.sourceChapters)&&q.sourceChapters.includes(3)).map(q=>q.id).sort();
  assert.equal(expected.length,18,"Reviewed Chapter 3 content count must be intentional");
  assert.deepEqual(encoded,expected);
  assert.ok(runtime.pack.contentPipeline.questions.every(q=>
    !Object.hasOwn(q,"sourceChapters")||
    (q.subject==="Religion"&&Array.isArray(q.sourceChapters)&&
      q.sourceChapters.every(v=>Number.isInteger(v)&&v>0&&v<100))));
  assert.ok(runtime.pack.contentPipeline.questions.every(q=>!Object.hasOwn(q,"sourceLineage")));
  assert.doesNotMatch(JSON.stringify(runtime.pack.contentPipeline.questions),/matchedEvidence|sourceCaptureHash|evidenceExcerptHash|learnerResponse|studentName|privateHistory/);
});

test("runtime keeps a compact chapter-scoped study-guide checklist without audit lineage",()=>{
  const source=historicalSource,runtime=historicalRuntime;
  const facts=runtime.pack.testGuideFacts?.religionChapters?.["3"];
  assert.ok(Array.isArray(facts)&&facts.length>=9,"Chapter 3 guide facts must survive runtime compaction");
  assert.ok(facts.some(row=>/(?:original|orignial|oirginal) sin/i.test(row)),"missing compact original-sin guide fact");
  for(const phrase of ["Church members","Pope Leo","Steps to Baptism"])
    assert.ok(facts.some(row=>row.toLowerCase().includes(phrase.toLowerCase())),"missing compact guide fact: "+phrase);
  assert.doesNotMatch(JSON.stringify(runtime.pack.testGuideFacts),/sourceCaptureHash|evidenceExcerptHash|learnerResponse|studentName|privateHistory/);
});


test("skill audit lineage stays in full pack and is omitted only from the runtime",()=>{
  const source=historicalSource,runtime=historicalRuntime;
  const full=source.pack.contentPipeline.skills;
  const small=runtime.pack.contentPipeline.skills;
  assert.equal(small.length,full.length);
  assert.ok(full.some(skill=>skill.sourceLineage?.quality==="page-exact"));
  const fullBytes=Buffer.byteLength(JSON.stringify(full),"utf8");
  const runtimeBytes=Buffer.byteLength(JSON.stringify(small),"utf8");
  assert.ok(fullBytes-runtimeBytes>12000,"remove enough redundant per-skill audit hashes for newly refreshed question banks");
  for(let i=0;i<full.length;i++){
    assert.equal(Object.hasOwn(small[i],"sourceLineage"),false,"browser skill must not carry teacher capture hashes");
    assert.equal(Object.hasOwn(small[i],"evidenceContract"),false,"browser skill must not repeat the QA contract");
    const normalized=value=>String(value).toLowerCase().replace(/[’‘]/g,"'").replace(/[^a-z0-9]+/g,' ').trim();
    const expectedTopics=source.pack.subjects.filter(row=>row.subject===full[i].subject).flatMap(row=>row.topics||[]).filter(topic=>(full[i].sourceLineage?.matchedEvidence||[]).some(line=>normalized(line).includes(normalized(topic))));
    assert.deepEqual(small[i].noteTopics,expectedTopics,'compact links reproduce exact source topic associations');
    for(const key of Object.keys(small[i]).filter(key=>key!=='noteTopics')){
      assert.deepEqual(small[i][key],full[i][key],"displayed skill data changed: "+full[i].id+"."+key);
    }
  }
});
test("retained original review questions stay date-bound, chapter-exact and free of audit-only text",()=>{
  const source=historicalSource,runtime=historicalRuntime;
  const original=source.pack.contentPipeline.questions.find(q=>
    q.subject==="Religion"&&religionChapterScopes(q).includes(3));
  assert.ok(original,"governed Chapter 3 question is required for a faithful review fixture");
  const envelope=structuredClone(source);
  const reviewVerifiedAt="2026-10-08T15:00:17.769Z";
  const reviewExpiresAt="2026-10-22T15:00:17.769Z";
  const reviewSourceHash=envelope.pack.sourceHash;
  envelope.pack.recentReviewPipeline.questions=[{
    ...original,reviewVerifiedAt,reviewExpiresAt,reviewSourceHash,
  }];
  const [candidate]=buildRuntimePack(envelope).pack.recentReviewPipeline.questions;
  assert.equal(candidate.id,original.id);
  assert.deepEqual(candidate.choices,original.choices);
  assert.equal(candidate.answer,original.answer);
  assert.equal(candidate.variantFingerprint,original.variantFingerprint||original.contentFingerprint);
  assert.deepEqual(candidate.sourceChapters,religionChapterScopes(original));
  assert.ok(candidate.sourceChapters.includes(3),"reviewed Chapter 3 scope is preserved");
  assert.deepEqual([candidate.reviewVerifiedAt,candidate.reviewExpiresAt,candidate.reviewSourceHash],
    [reviewVerifiedAt,reviewExpiresAt,reviewSourceHash]);
  for(const field of ["sourceLineage","sourceFact","contentFingerprint","rubric","evidenceContract","sourceEvidence","provenance"]){
    assert.equal(Object.hasOwn(candidate,field),false,"recent-review browser payload includes audit field: "+field);
  }
  const bad=structuredClone(envelope);
  delete bad.pack.recentReviewPipeline.questions[0].reviewExpiresAt;
  assert.throws(()=>buildRuntimePack(bad),/missing its verified source or expiry window/);
});

test("retired review skills keep dated source windows without exposing teacher audit hashes",()=>{
  // Recent review legitimately expires. Use the frozen reviewed snapshot for nonempty review coverage.
  const original=historicalSource.pack.recentReviewPipeline.skills;
  const compact=historicalRuntime.pack.recentReviewPipeline.skills;
  assert.ok(original.length>0,"historical reviewed fixture needs a retained review skill");
  assert.equal(compact.length,original.length);
  for(let index=0;index<original.length;index++){
    const {sourceLineage,evidenceContract,...expected}=original[index];
    assert.deepEqual(compact[index],expected,"review skill must retain exactly the learner-facing and dated fields");
    for(const field of ["reviewVerifiedAt","reviewExpiresAt","reviewSourceHash"])
      assert.equal(compact[index][field],original[index][field]);
  }
  const noReviewSkills=structuredClone(source);
  delete noReviewSkills.pack.recentReviewPipeline.skills;
  assert.deepEqual(buildRuntimePack(noReviewSkills).pack.recentReviewPipeline.skills,[],
    "partial lesson fixtures without archived review skills remain supported");
  const malformed=structuredClone(source);
  malformed.pack.recentReviewPipeline.skills={unexpected:true};
  assert.throws(()=>buildRuntimePack(malformed),/invalid recentReviewPipeline.skills/);
});

test("curriculum turnover cannot defeat the 30 percent runtime budget with retired full-evidence questions",()=>{
  const envelope=structuredClone(historicalSource);
  const retiredSkills=envelope.pack.contentPipeline.skills.filter((_,index)=>index%3===0);
  const retiredIds=new Set(retiredSkills.map(skill=>skill.id));
  const retired=envelope.pack.contentPipeline.questions.filter(q=>retiredIds.has(q.skill));
  const current=envelope.pack.contentPipeline.questions.filter(q=>!retiredIds.has(q.skill));
  assert.ok(retired.length>0&&current.length>0,"both current and review questions are needed");
  const reviewVerifiedAt="2026-10-08T15:00:17.769Z";
  const reviewExpiresAt="2026-10-22T15:00:17.769Z";
  const reviewSourceHash=envelope.pack.sourceHash;
  envelope.pack.contentPipeline.skills=envelope.pack.contentPipeline.skills.filter(skill=>!retiredIds.has(skill.id));
  envelope.pack.contentPipeline.questions=current;
  envelope.pack.recentReviewPipeline.skills=retiredSkills.map(skill=>({
    ...skill,reviewVerifiedAt,reviewExpiresAt,reviewSourceHash,
  }));
  envelope.pack.recentReviewPipeline.questions=retired.map(question=>({
    ...question,reviewVerifiedAt,reviewExpiresAt,reviewSourceHash,
  }));
  const packed=buildRuntimePack(envelope);
  assert.equal(packed.pack.recentReviewPipeline.questions.length,retired.length);
  assert.equal(packed.pack.contentPipeline.questions.length,current.length);
  const fullBytes=Buffer.byteLength(JSON.stringify(envelope),"utf8");
  const runtimeBytes=Buffer.byteLength(runtimePackJson(envelope),"utf8");
  assert.ok(runtimeBytes<fullBytes*.7,{fullBytes,runtimeBytes});
});

test('only page-exact lineage can supply compact Reading text-set scope identifiers',()=>{
  const fixture=structuredClone(historicalSource);
  const [approved,unverified]=fixture.pack.contentPipeline.questions.filter(row=>row.subject==='Reading / ELA').slice(0,2);
  assert.ok(approved&&unverified);
  approved.sourceLineage.matchedEvidence.push('Unit 1 Text Set 3: reviewed source match');
  unverified.sourceLineage.matchedEvidence.push('Unit 1 Text Set 3: unverified source');
  unverified.sourceLineage.quality='unknown';
  const questions=buildRuntimePack(fixture).pack.contentPipeline.questions;
  assert.deepEqual(questions.find(q=>q.id===approved.id).sourceTestScopes,['Unit 1 Text Set 3']);
  assert.equal(questions.find(q=>q.id===unverified.id).sourceTestScopes,undefined);
  assert.doesNotMatch(JSON.stringify(questions),/reviewed source match|sourceCaptureHash/);
});


function assertReadingProof(source,runtime){
  const page=source.sourcePages.find(row=>row.title==='Reading Work'&&
    row.url==='https://sites.google.com/view/abvmgr2/reading-work');
  assert.ok(page,'governed pack must identify the current teacher Reading Work source');
  const evidence=source.pack.contentPipeline.questions.filter(row=>
    row.subject==='Reading / ELA'&&
    row.sourceLineage?.quality==='page-exact'&&
    row.sourceLineage?.sourceTitle==='Reading Work'&&
    row.sourceLineage?.sourceUrl===page.url&&
    row.sourceLineage?.sourceCaptureHash===page.contentHash&&
    row.sourceLineage?.sourceCheckedAt===page.checkedAt&&
    page.checkedAt===source.pack.sourceCheckedAt&&
    row.sourceLineage?.matchedEvidence?.length);

  const attested=runtime.pack.contentPipeline.questions.filter(row=>row.readingWorkTopicVerified===true);
  assert.deepEqual(attested.map(row=>row.id).sort(),evidence.map(row=>row.id).sort());
  assert.ok(attested.every(row=>row.subject==='Reading / ELA'));
  assert.ok(!attested.some(row=>row.skill==='singular-plural-nouns'),
    'Nov 12 grammar belongs to the Tests page and must not be borrowed');
  assert.doesNotMatch(JSON.stringify(attested),/sourceLineage|matchedEvidence|sourceCaptureHash|evidenceExcerptHash/);
  return evidence.length;
}

test('mobile runtime preserves only current page-exact Reading Work topic attestations',()=>{
  assert.ok(assertReadingProof(historicalSource,historicalRuntime)>=3,'nonempty positive control');
  assertReadingProof(source,runtime);
  const withdrawn=structuredClone(source);
  withdrawn.pack.contentPipeline.questions=withdrawn.pack.contentPipeline.questions.filter(q=>q.subject!=='Reading / ELA');
  assert.equal(assertReadingProof(withdrawn,buildRuntimePack(withdrawn)),0);
});

test('a mismatched teacher capture, forged flag or unverified lineage cannot certify a runtime topic',()=>{
  const source=historicalSource;
  const reading=source.pack.contentPipeline.questions.find(row=>
    row.subject==='Reading / ELA'&&row.sourceLineage?.sourceTitle==='Reading Work');
  assert.ok(reading);
  const altered=structuredClone(source);
  altered.sourcePages.find(row=>row.title==='Reading Work').contentHash='b'.repeat(64);
  assert.equal(buildRuntimePack(altered).pack.contentPipeline.questions
    .filter(row=>row.readingWorkTopicVerified===true).length,0);
  const forged=structuredClone(source);
  const row=forged.pack.contentPipeline.questions.find(row=>row.id===reading.id);
  row.readingWorkTopicVerified=true;
  row.sourceLineage.quality='unverified';
  assert.equal(buildRuntimePack(forged).pack.contentPipeline.questions
    .find(item=>item.id===reading.id).readingWorkTopicVerified,undefined);
  const wrongCheck=structuredClone(source);
  wrongCheck.sourcePages.find(row=>row.title==='Reading Work').checkedAt='2026-10-01T00:00:00Z';
  assert.equal(buildRuntimePack(wrongCheck).pack.contentPipeline.questions
    .filter(row=>row.readingWorkTopicVerified===true).length,0);
});


test("expired recent review cannot block fresh curriculum on the strict runtime budget",()=>{
  const envelope=structuredClone(source);
  const currentQuestions=structuredClone(envelope.pack.contentPipeline.questions);
  // Native continuity drops expired review skills/questions; model that legitimate empty bank without altering current content.
  envelope.pack.recentReviewPipeline.skills=[];
  envelope.pack.recentReviewPipeline.questions=[];
  const before=structuredClone(envelope);
  const packed=buildRuntimePack(envelope);
  const fullBytes=Buffer.byteLength(JSON.stringify(envelope),"utf8");
  const runtimeBytes=Buffer.byteLength(runtimePackJson(envelope),"utf8");
  assert.ok(runtimeBytes<fullBytes*.7,{fullBytes,runtimeBytes});
  assert.equal(packed.pack.contentPipeline.questions.length,currentQuestions.length);
  assert.deepEqual(packed.pack.recentReviewPipeline.questions,[]);
  for(const field of ["importantDates","lunchMenu","lunchArchive","homework","subjects","reminders","parentNotices","sourceAdjudication","uploadedNoticeHash"])
    assert.deepEqual(packed.pack[field],envelope.pack[field],field+" must be preserved");
  assert.deepEqual(packed.sourcePages,envelope.sourcePages);
  assert.deepEqual(envelope,before,"full governed source remains intact");
});

test('a sparse curriculum with expired review retains a lossless calendar within the runtime budget',async()=>{
  const fixture=structuredClone(source);
  const bank=fixture.pack.contentPipeline;
  bank.skills=bank.skills.slice(0,1);
  bank.questions=bank.questions.filter(q=>q.skill===bank.skills[0].id).slice(0,8);
  bank.coverage=bank.coverage.filter(c=>c.skillId===bank.skills[0].id);
  fixture.pack.recentReviewPipeline.skills=[];
  fixture.pack.recentReviewPipeline.questions=[];
  fixture.pack.importantDates=Array.from({length:5},()=>source.pack.importantDates).flat();
  const wire=runtimePackJson(fixture);
  assert.ok(Buffer.byteLength(wire)<.7*Buffer.byteLength(JSON.stringify(fixture)));
  const parsed=JSON.parse(wire);
  assert.equal(parsed.pack.importantDates.count,fixture.pack.importantDates.length);
  const window={};
  const script=fs.readFileSync('pages/school-updates.js','utf8');
  const {runInNewContext}=await import('node:vm');
  runInNewContext(script,{window,Blob,Response,DecompressionStream,atob});
  const {expandCalendar}=window.ABVMSchoolUpdates;
  const broken=JSON.parse(wire);
  broken.pack.importantDates.count++;
  await assert.rejects(expandCalendar(broken),/Invalid calendar/);
  assert.deepEqual(await expandCalendar(parsed),buildRuntimePack(fixture));
});
