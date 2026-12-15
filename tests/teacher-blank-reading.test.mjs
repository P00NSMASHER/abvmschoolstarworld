import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {pageLines, parseReadingWork} from '../scripts/teacher-page-parsers.mjs';
import {assertSafeTeacherRefresh} from '../scripts/assert-safe-teacher-refresh.mjs';
import {runtimePackJson} from '../scripts/build-runtime-pack.mjs';
import {questionsForTest} from '../pages/study-hub-core.mjs';
import {READING_AND_GRAPH_FAMILIES} from '../scripts/curriculum-families/reading-and-graphs.mjs';
import {automaticCurriculumFamilyEligible} from '../scripts/curriculum-family-registry.mjs';

// Sanitized public Reading Work blocks observed Dec 15. Preserve the layout,
// the split spans and both nonbreaking spaces, omitting site chrome and styles.
const reading = `<h1>Reading Work</h1>
  <p dir="ltr"><span>Stories:\u00a0</span></p>
  <p><span>Sight Words: </span><span>ready, leaves, bird, flower, far, field, until, orange, grow, light</span></p>
  <p><span>Phonics: </span><span>3 letter blends (scr-spr-str-thr-spl-shr)</span></p>
  <p><span>Vocab Words:\u00a0</span></p>
  <p><span>Reading Comprehension: </span><span>poetry</span></p>
  <p><span>Word Structure: </span><span>compound words</span></p>`;

test('blank fields preserve real adjacent lessons and never generate an empty topic',()=>{
  const status = {};
  const result = parseReadingWork(pageLines(reading), status);
  assert.deepEqual(result.stories, []);
  assert.equal(result.vocabulary, '');
  assert.equal(status.stories,'blank');
  assert.equal(status.vocabulary,'blank');
  assert.equal(result.comprehension,'Poetry');
  assert.equal(result.wordStructure,'compound words');
  assert.match(result.sightWords,/ready, leaves/);
  assert.match(result.phonics,/3 letter blends/);
});

test('story titles recover after a blank week and split spans or a quoted continuation are readable',()=>{
  for(const value of ['Stories :</span><span>“Spring Rain”','Stories:</span></p><p><span>“Spring Rain”']){
    const result=parseReadingWork(pageLines(reading.replace('Stories:',value)));
    assert.deepEqual(result.stories,['Spring Rain']);
  }
});

test('missing, ambiguous, conflicting and unreadable fields are not blank postings',()=>{
  for(const [input,expected] of [
    [reading.replace('Stories:', 'Changed heading'), 'missing-label'],
    [reading.replace('Stories:', 'Stories:</span></p><p><span>unknown layout'), 'ambiguous-continuation'],
    [reading+'<p>Stories: Another one</p>', 'conflicting-labels'],
    [reading.replace('Stories:', 'Stories: “”'), 'unreadable'],
  ]){
    const status={};
    assert.throws(()=>parseReadingWork(pageLines(input),status),/Reading Work/);
    assert.equal(status.stories,expected);
  }
  assert.throws(()=>parseReadingWork(pageLines(reading).map(line=>line.split(':')[0]+':')),/no usable instruction/);
});

// Execute the real entry point in a separate process. No test switch or
// alternate source can be enabled in production. Never write a production pack.
const paragraphs = rows=>rows.map(line=>'<p>'+line+'</p>').join('');
const fixtures = {
  home: paragraphs(['Grade 2 - Mrs. Benulis', 'Specials Schedule:', 'Monday: Music', 'Tuesday: Art',
    'Wednesday: Mass', 'Thursday: Gym', ...Array.from({length:8},(_,i)=>'Monday Dec. '+(i+1)+': Event '+i)]),
  homework: paragraphs(['Homework','Spelling Choice Board activity']),
  'reading-work': reading,
  'weekly-spelling-list': '<h1>Weekly Spelling List</h1>'+['Skill: long e','Basic Words','bee','leaf','queen']
    .map(word=>'<small><span>'+word+'</span></small>').join(''),
  tests: paragraphs(['Tests','Wednesday Dec. 16: Math (graphs)','Friday Dec. 18: Grammar (verbs)',
    'Friday Dec. 18: Spelling (long e)/Handwriting','Friday Dec. 18: Religion ch. 6']),
  religion: paragraphs(['Religion','Unit 2: Love','Chapter 6: Love others']),
};
function refresh(overrides={}, failure=''){
  const dir=mkdtempSync(join(tmpdir(),'abvm-reading-'));
  const path=join(dir,'receipt.json'), output=join(dir,'preview.json');
  const script=fileURLToPath(new URL('../scripts/refresh-teacher-pages.mjs',import.meta.url));
  const bootstrap=`
    const pages=${JSON.stringify({...fixtures,...overrides})};
    const mode=${JSON.stringify(failure)};
    const Clock=Date;
    globalThis.Date=class extends Clock {
      static now(){return Clock.parse('2026-12-15T13:00:00Z')}
      constructor(...args){super(...(args.length?args:[Date.now()]))}
    };
    globalThis.setTimeout=(fn)=>queueMicrotask(fn);
    globalThis.fetch=async url=>{
      const page=new URL(url).pathname.split('/').pop();
      const problem=page==='reading-work'?mode:'';
      if(problem==='network-error')throw Error('PRIVATE_RESPONSE');
      return {ok:problem!=='http-503',status:problem==='http-503'?503:200,
        url:problem==='unexpected-url'?'https://example.invalid/PRIVATE_RESPONSE':url,
        text:async()=>pages[page]||''};
    };
  `;
  try {
    const run=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(bootstrap),
      script,'--autopilot-report='+path,'--curriculum-preview-output='+output],{encoding:'utf8',timeout:15000});
    const report=JSON.parse(readFileSync(path,'utf8'));
    if(run.status!==0){
      assert.throws(()=>readFileSync(output),{code:'ENOENT'});
      assert.equal(report.status,'INCOMPLETE',run.stderr);
      assert.throws(()=>assertSafeTeacherRefresh(report,{}),/report invalid/);
      assert.doesNotMatch(JSON.stringify(report),/PRIVATE_RESPONSE|https:|Choice Board|ready, leaves/i);
      return {report,error:run.stderr};
    }
    const data=JSON.parse(readFileSync(output,'utf8'));
    assertSafeTeacherRefresh(report,data);
    return {report,data};
  } finally { rmSync(dir,{recursive:true,force:true}); }
}

test('six verified pages publish the other subjects, clear stale material and bind new tests to their own skills',()=>{
  const {data,error}=refresh();
  assert.ok(data,error);
  assert.equal(data.sourcePages.length,6);
  const {pack}=data;
  const row=pack.subjects.find(s=>s.subject==='Reading / ELA');
  assert.ok(!row.topics.some(x=>/^(Story|Vocabulary):/i.test(x)));
  assert.deepEqual(pack.vocabulary,[]);
  assert.ok(pack.gaps.some(x=>x.includes('Stories blank')));
  assert.ok(pack.gaps.some(x=>x.includes('Vocab Words blank')));
  assert.ok(pack.importantDates.some(e=>e.label==='Math (graphs)'&&e.date==='Wednesday, Dec. 16'));
  assert.equal(pack.homework[0].subject,'Spelling');
  const questions=pack.contentPipeline.questions;
  assert.ok(!questions.some(q=>q.skill.startsWith('vocabulary-')));
  for(const f of READING_AND_GRAPH_FAMILIES){
    assert.equal(automaticCurriculumFamilyEligible(f),true,f.id);
    const practice=questions.filter(q=>q.skill===f.id);
    assert.equal(practice.length,8,f.id);
    assert.ok(practice.every(q=>q.sourceLineage.quality==='page-exact'));
    assert.ok(practice.every(q=>q.choices.filter(choice=>choice===q.answer).length===1));
  }
  const runtime=JSON.parse(runtimePackJson(data)).pack;
  for(const bank of [questions,runtime.contentPipeline.questions]){
    const others=[{subject:'Math',skill:'addition'},{subject:'Reading / ELA',skill:'sentence-types'}];
    for(const [label,skill] of [['Math (graphs)','math-graphs'],['Grammar (verbs)','grammar-verbs'],
      ['Spelling (long e) / Handwriting','long-e']]){
      assert.deepEqual(questionsForTest({label},[...bank,...others]),bank.filter(q=>q.skill===skill));
      assert.deepEqual(questionsForTest({label},others),[]);
    }
  }
  const again=refresh().data;
  assert.equal(again.pack.sourceHash,pack.sourceHash);
  const changed=refresh({'reading-work':reading.replace('Stories:', 'Stories: "Spring Rain"')
    .replace('Vocab Words:', 'Vocab Words: family, visit').replace('compound words','prefixes')}).data;
  assert.notEqual(changed.pack.sourceHash,pack.sourceHash);
  assert.ok(changed.pack.subjects.find(s=>s.subject==='Reading / ELA').topics.includes('Story: Spring Rain'));
  assert.ok(!changed.pack.gaps.some(x=>/Stories blank|Vocab Words blank/.test(x)));
  assert.equal(changed.pack.vocabulary.length,2);
  assert.ok(!changed.pack.contentPipeline.questions.some(q=>q.skill==='compound-words'));
});

test('broken teacher responses leave a safe diagnostic, never a fresh pack',()=>{
  for(const [body,code] of [['','empty-response'],['<title>Sign in</title>','sign-in'],
    ['<p>PRIVATE_RESPONSE</p>','missing-heading'],[reading,'unexpected-url'],[reading,'network-error'],[reading,'http-503']]){
    const {report}=refresh({'reading-work':body},code);
    assert.equal(report.stage,'fetch');
    assert.equal(report.pages['reading-work'],code);
  }
  const {report}=refresh({'reading-work':reading.replace('Stories:', 'PRIVATE_RESPONSE')});
  assert.equal(report.stage,'reading-work');
  assert.equal(report.reading.stories,'missing-label');
});
