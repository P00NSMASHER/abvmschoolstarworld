import {readFileSync} from 'node:fs';
// The queue needs a Faith round even when a legitimate teacher update
// withdraws current Religion practice. The original, reviewed October/November
// bank is used in this intercepted browser fixture only, never in production.
const faithSnapshot=JSON.parse(readFileSync(new URL(
  '../fixtures/abvm-source-snapshot-2026-11-09.json',import.meta.url),'utf8')).pack;
export function withOriginalFaithFixture(envelope){
  const pack=envelope.pack, isFaith=row=>row.subject==='Religion';
  pack.subjects=[...pack.subjects.filter(row=>!isFaith(row)),...structuredClone(faithSnapshot.subjects.filter(isFaith))];
  const pipeline=pack.contentPipeline;
  for(const key of ['skills','questions']){
    pipeline[key]=[...pipeline[key].filter(row=>!isFaith(row)),...structuredClone(faithSnapshot.contentPipeline[key].filter(isFaith))];
  }
  pipeline.qa={...pipeline.qa,skillCount:pipeline.skills.length,questionCount:pipeline.questions.length,
    subjectCoverage:[...new Set(pipeline.questions.map(row=>row.subject))]};
  return envelope;
}

