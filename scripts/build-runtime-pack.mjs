import {gzipSync} from 'node:zlib';
import {exactSkillTopics} from '../pages/study-notes-scope.mjs';
import {correctOriginalQuestion} from './question-corrections.mjs';
import fs from "node:fs";
import {religionChapterScopes} from "../pages/study-hub-core.mjs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const INPUT=new URL("../pages/data/study-pack.json",import.meta.url);
const OUTPUT=new URL("../pages/data/study-pack-runtime.json",import.meta.url);
export const RUNTIME_QUESTION_FIELDS=Object.freeze([
  "id","subject","skill","questionType","prompt","choices","answer","explanation","hint",
  "dok","difficulty","standards","domain","variantFingerprint","richContent","choiceDiagnostics","sourceChapters","sourceTestScopes","sourceTestDate","weekOf","studiedOn","readingWorkTopicVerified"
]);

function clone(value){return JSON.parse(JSON.stringify(value));}
function religionGuideFacts(skills){
  const chapters=new Map();
  for(const skill of skills||[])for(const evidence of skill?.sourceLineage?.matchedEvidence||[]){
    const match=String(evidence).match(/^\s*Chapter\s+([1-9]\d*)\s*:/i);
    if(!match)continue;
    const facts=String(evidence).split(/\s*\*\s*/).slice(1).map(value=>value.trim()).filter(Boolean);
    if(!chapters.has(match[1]))chapters.set(match[1],[]);
    const saved=chapters.get(match[1]);
    for(const fact of facts)if(!saved.includes(fact))saved.push(fact);
  }
  return Object.fromEntries([...chapters.entries()].sort((a,b)=>Number(a[0])-Number(b[0])));
}
// Emit only a boolean topic attestation, never raw teacher lines, capture hashes,
// identities, or an assertion that the teacher assigned a skill to a test date.
function currentReadingWorkProof(question,envelope){
  const lineage=question?.sourceLineage;
  const pack=envelope?.pack;
  const page=(Array.isArray(envelope?.sourcePages)?envelope.sourcePages:[])
    .find(row=>row?.title==='Reading Work'&&
      row.url==='https://sites.google.com/view/abvmgr2/reading-work');
  return question?.subject==='Reading / ELA'&&
    lineage?.quality==='page-exact'&&
    lineage.sourceTitle==='Reading Work'&&
    lineage.sourceUrl===page?.url&&
    /^[0-9a-f]{64}$/.test(lineage.sourceCaptureHash||'')&&
    lineage.sourceCaptureHash===page?.contentHash&&
    lineage.sourceCheckedAt===page?.checkedAt&&
    page.checkedAt===pack?.sourceCheckedAt&&
    typeof pack?.sourceHash==='string'&&pack.sourceHash.length>0&&
    pack.contentPipeline?.sourceHash===pack.sourceHash&&
    Array.isArray(lineage.matchedEvidence)&&lineage.matchedEvidence.some(
      evidence=>typeof evidence==='string'&&evidence.trim());
}
function pickQuestion(question){
  question=correctOriginalQuestion(question);
  // This public pack gets compact instructional content, never governance metadata.
  const picked=Object.fromEntries(
    RUNTIME_QUESTION_FIELDS
      .filter(key=>key!=="sourceChapters"&&key!=="readingWorkTopicVerified"&&Object.prototype.hasOwnProperty.call(question||{},key))
      .map(key=>[key,question[key]])
  );
  // contentFingerprint and sourceFact remain in the governed full pack. The browser
  // does not consume sourceFact, and variantFingerprint is its stable item identity.
  // Preserve that identity if an older row only has contentFingerprint.
  if(!picked.variantFingerprint&&question?.contentFingerprint)picked.variantFingerprint=question.contentFingerprint;
  const l=question?.sourceLineage;
  const validLineage=l?.quality==="page-exact" &&
    /^https:\/\/sites\.google\.com\//.test(l.sourceUrl||"") &&
    /^[a-fA-F0-9]{64}$/.test(l.sourceCaptureHash||"") &&
    /^sha256:[a-f0-9]{64}$/.test(l.evidenceExcerptHash||"");
  if(question?.subject==="Reading / ELA"&&validLineage){
    const scopes=new Set();
    for(const entry of l.matchedEvidence||[]){
      if(typeof entry!=="string")continue;
      for(const match of entry.matchAll(/\bunit\s*(\d+)\s*text\s*set\s*(\d+)\b/gi)){
        scopes.add("Unit "+Number(match[1])+" Text Set "+Number(match[2]));
      }
    }
    if(scopes.size)picked.sourceTestScopes=[...scopes];
  }
  if(question?.subject==="Religion"&&validLineage){
    const scopes=religionChapterScopes({subject:"Religion",sourceLineage:l});
    if(scopes.length)picked.sourceChapters=scopes;
  }
  return picked;
}
export function buildRuntimePack(envelope){
  if(!envelope?.pack?.sourceSufficient)throw new Error("Full study pack is not source-sufficient");
  const runtime=clone(envelope);
  const questions=runtime.pack?.contentPipeline?.questions;
  if(!Array.isArray(questions))throw new Error("Full study pack is missing contentPipeline.questions");
  runtime.pack.contentPipeline.questions=questions.map(question=>{
    const picked=pickQuestion(question);
    if(currentReadingWorkProof(question,envelope))picked.readingWorkTopicVerified=true;
    return picked;
  });
  const skills=runtime.pack.contentPipeline.skills;
  if(!Array.isArray(skills))throw new Error("Full study pack is missing contentPipeline.skills");
  // Keep all reviewed-source and curriculum QA evidence in the governed full
  // pack. The mobile app consumes the already-integrated dates, notices, notes,
  // skills and questions; it does not read these duplicate intake/audit indexes.
  delete runtime.uploadedNotices;
  // Import bookkeeping and scheduler configuration remain in the certified full pack.
  // The runtime uses the merged notice texts/dates and source receipts, never these duplicate indexes.
  delete runtime.pack.uploadedNoticeTopics;
  delete runtime.syncPolicy;
  for(const key of ["coverage","qa","sourcePolicy","studyNotesBySubject"])
    delete runtime.pack.contentPipeline[key];
  // Audit lineage and assessment contracts stay intact in the governed full pack.
  // Phone/tablet clients use the skill ID, label and teaching notes, not hashes
  // or raw teacher evidence repeated once for every skill in the runtime pack.
  const scopedReligionFacts=religionGuideFacts(envelope.pack.contentPipeline.skills);
  if(Object.keys(scopedReligionFacts).length)runtime.pack.testGuideFacts={religionChapters:scopedReligionFacts};
  runtime.pack.contentPipeline.skills=skills.map(({sourceLineage,evidenceContract,...skill})=>({...skill,noteTopics:exactSkillTopics(envelope.pack,{...skill,sourceLineage})}));
  // Retained review skill notes must not ship teacher capture hashes or QA contracts.
  const reviewSkills=runtime.pack?.recentReviewPipeline?.skills ?? [];
  if(!Array.isArray(reviewSkills))throw new Error("Full study pack has invalid recentReviewPipeline.skills");
  runtime.pack.recentReviewPipeline.skills=reviewSkills.map(({sourceLineage,evidenceContract,...skill})=>skill);
  // The 14-day review bank may retain previously verified question families.
  // Those full records carry large governance-only source/evidence fields;
  // compact them exactly like current questions, but keep dated expiry proof.
  const reviewQuestions=runtime.pack?.recentReviewPipeline?.questions;
  if(!Array.isArray(reviewQuestions))throw new Error("Full study pack is missing recentReviewPipeline.questions");
  runtime.pack.recentReviewPipeline.questions=reviewQuestions.map(question=>{
    if(!["reviewVerifiedAt","reviewExpiresAt","reviewSourceHash"].every(field=>
      typeof question?.[field]==="string"&&question[field].trim())){
      throw new Error("Recent-review question is missing its verified source or expiry window");
    }
    const picked=pickQuestion(question);
    for(const field of ["reviewVerifiedAt","reviewExpiresAt","reviewSourceHash"])picked[field]=question[field];
    return picked;
  });
  return runtime;
}
export function runtimePackJson(envelope){
  const runtime=buildRuntimePack(envelope);
  const plain=JSON.stringify(runtime)+"\n";
  // When review questions expire the retained calendar can dominate the
  // payload. Encode only that array on the wire, keeping every event and
  // its complete source trail. The ordinary representation stays unchanged.
  if(Buffer.byteLength(plain)<Buffer.byteLength(JSON.stringify(envelope))*.7)return plain;
  const events=runtime.pack.importantDates;
  if(!Array.isArray(events)||!events.length)return plain;
  const bytes=Buffer.from(JSON.stringify(events));
  runtime.pack.importantDates={gzip:gzipSync(bytes).toString('base64'),count:events.length};
  const compact=JSON.stringify(runtime)+"\n";
  return Buffer.byteLength(compact)<Buffer.byteLength(plain)?compact:plain;
}

const isDirect=process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1]);
if(isDirect){
  const source=JSON.parse(fs.readFileSync(INPUT,"utf8"));
  const output=runtimePackJson(source);
  const fullBytes=Buffer.byteLength(JSON.stringify(source),"utf8");
  const runtimeBytes=Buffer.byteLength(output,"utf8");
  if(runtimeBytes>=fullBytes*.7){
    const reductionPercent=Math.round((1-runtimeBytes/fullBytes)*1000)/10;
    throw new Error(`Runtime study pack did not shrink by at least 30% (fullBytes=${fullBytes}, runtimeBytes=${runtimeBytes}, reductionPercent=${reductionPercent})`);
  }
  fs.writeFileSync(OUTPUT,output,"utf8");
  console.log("Runtime study pack generated",{fullBytes,runtimeBytes,reductionPercent:Math.round((1-runtimeBytes/fullBytes)*1000)/10});
}
