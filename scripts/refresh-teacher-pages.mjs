import { createHash } from 'node:crypto';
import { teacherVocabularyTerms } from '../pages/grade2-original-vocabulary.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assertExpectedTeacherPageUrl,
  cleanTeacherText,
  hasTeacherHomeHeading,
  parseTeacherSpecials,
  pageLines,
  parseGoogleSitesSpellingList,
  parseHomework,
  parseReadingWork,
  teacherContentLines,
} from './teacher-page-parsers.mjs';
import { validateUploadedNoticePolicy } from './uploaded-notice-policy.mjs';
import { supersededByReviewedPlanner } from './teacher-event-precedence.mjs';
import { refreshLunchPublication } from './lunch-publication.mjs';
import {
  buildGrade2ContentPipeline,
  mergeGrade2StudyNotes,
  validateGrade2ContentPipeline,
} from './grade2-content-pipeline.mjs';
import {
  buildCurriculumCoveragePlan,
  writeCurriculumCoveragePlan,
} from './curriculum-coverage-autopilot.mjs';
import {
  buildRecentReviewPipeline,
  TEACHER_EVENT_HISTORY_DAYS,
  validateRecentReviewPipeline,
} from './curriculum-continuity.mjs';
import { buildSchoolChangeFeed, validateSchoolChangeFeed } from './school-change-feed.mjs';
import { curriculumFamilyRegistrySnapshot } from './curriculum-family-registry.mjs';
import { parseCurriculumPreviewOptions } from './curriculum-preview-options.mjs';
import { upcomingTeacherTests, teacherTestDateMatchesWeekday } from './teacher-test-focus.mjs';
import { schoolWeekLabel, preservedPostingWeek } from './school-week-label.mjs';
import { actionableTeacherHomeworkRows, studyPackHomeworkSummary } from './homework-posting.mjs';

const DATA_PATH = new URL('../pages/data/study-pack.json', import.meta.url);
const UPLOADED_NOTICES_PATH = new URL('../pages/data/uploaded-notices.json', import.meta.url);
const SITE_ROOT = 'https://sites.google.com/view/abvmgr2';
const PAGE_PATHS = [
  ['home', 'Home'],
  ['homework', 'Homework'],
  ['reading-work', 'Reading Work'],
  ['weekly-spelling-list', 'Weekly Spelling List'],
  ['tests', 'Tests'],
  ['religion', 'Religion'],
];
const DAY_NAMES = 'Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday';
const MONTHS = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};

const {
  activeCurriculumFeatureFlags,
  curriculumPreviewOutput,
} = parseCurriculumPreviewOptions(process.argv, {
  productionDataPath: fileURLToPath(DATA_PATH),
  curriculumFamilies: curriculumFamilyRegistrySnapshot(),
});

// The workflow always retains this file. Until coverage succeeds it is a
// failure receipt, deliberately invalid as a curriculum plan. Only emit known
// field names and status codes, never HTML, redirects or exception messages.
const reportArg = process.argv.find(arg => arg.startsWith('--autopilot-report='));
const outputPath = reportArg?.slice('--autopilot-report='.length);
if (reportArg && !outputPath) throw new Error('Autopilot report path cannot be empty.');
if (outputPath) {
  if ([fileURLToPath(DATA_PATH), fileURLToPath(UPLOADED_NOTICES_PATH), curriculumPreviewOutput].includes(resolve(outputPath))) {
    throw new Error('The coverage report must be separate from source and preview data.');
  }
  mkdirSync(dirname(outputPath), { recursive: true });
}
const scan = {
  status: 'INCOMPLETE', startedAt: new Date().toISOString(),
  pages: Object.fromEntries(PAGE_PATHS.map(([path]) => [path, 'pending'])),
  reading: {},
};
function checkpoint(stage) {
  if (outputPath) writeFileSync(outputPath, JSON.stringify({ ...scan, stage }, null, 2) + '\n');
}

async function fetchPage(path, title) {
  const url = `${SITE_ROOT}/${path}`;
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      scan.pages[path] = 'network-error';
      const response = await fetch(url, {
        headers: { accept: 'text/html', 'user-agent': 'ABVM-Parent-Companion/1.0' },
        redirect: 'follow',
        signal: AbortSignal.timeout(25_000),
      });
      scan.pages[path] = 'http-' + response.status;
      if (!response.ok) throw new Error(`${title} returned HTTP ${response.status}.`);
      scan.pages[path] = 'unexpected-url';
      assertExpectedTeacherPageUrl(response.url, url);
      scan.pages[path] = 'body-error';
      const html = await response.text();
      if (new URL(response.url).hostname === 'accounts.google.com' || /<title>\s*Sign in(?:\s|<)/i.test(html)) {
        scan.pages[path] = 'sign-in';
        throw new Error(`${title} unexpectedly requires Google sign-in.`);
      }
      scan.pages[path] = html.trim() ? 'parse-error' : 'empty-response';
      const lines = pageLines(html);
      const spellingList = title === 'Weekly Spelling List' ? parseGoogleSitesSpellingList(html) : null;
      // Include the teacher's actual Google Sites <small><span> words in source
      // hashes, so changing a spelling word triggers a real curriculum update.
      if (spellingList?.words.length) {
        lines.push(...spellingList.words.map(word => `Official spelling word: ${word}`));
        if (spellingList.skill) lines.push(spellingList.skill);
      }
      const hasExpectedHeading = title === 'Home'
        ? hasTeacherHomeHeading(lines)
        : lines.some(line => line.toLowerCase() === title.toLowerCase());
      if (!hasExpectedHeading) {
        if (html.trim()) scan.pages[path] = 'missing-heading';
        throw new Error(`${title} did not contain its expected page heading.`);
      }
      scan.pages[path] = 'heading-verified';
      return { title, url, lines, spellingList };
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 1_500));
    }
  }
  throw new Error(`${title} failed after 3 attempts: ${lastError?.message || lastError}`);
}

function formatMonth(raw) {
  const clean = raw.replace('.', '').toLowerCase();
  const labels = {
    jan: 'Jan.', january: 'Jan.', feb: 'Feb.', february: 'Feb.', mar: 'Mar.', march: 'Mar.',
    apr: 'Apr.', april: 'Apr.', may: 'May', jun: 'Jun.', june: 'Jun.', jul: 'Jul.', july: 'Jul.',
    aug: 'Aug.', august: 'Aug.', sep: 'Sept.', sept: 'Sept.', september: 'Sept.', oct: 'Oct.', october: 'Oct.',
    nov: 'Nov.', november: 'Nov.', dec: 'Dec.', december: 'Dec.',
  };
  return labels[clean] || '';
}

function parseDatedLines(lines) {
  const items = [];
  const rangePattern = new RegExp(`^(${DAY_NAMES})\\s+([A-Za-z]+)(?:\\.\\s*|\\s+)(\\d{1,2})\\s*&\\s*(${DAY_NAMES})\\s+([A-Za-z]+)(?:\\.\\s*|\\s+)(\\d{1,2}):\\s*(.+)$`, 'i');
  const singlePattern = new RegExp(`^(${DAY_NAMES})\\s+([A-Za-z]+)(?:\\.\\s*|\\s+)(\\d{1,2}):\\s*(.+)$`, 'i');
  for (const line of lines) {
    let match = line.match(rangePattern);
    if (match) {
      items.push({
        date: `${match[1]}–${match[4]}, ${formatMonth(match[2])} ${Number(match[3])}–${Number(match[6])}`,
        label: cleanTeacherText(match[7]),
      });
      continue;
    }
    match = line.match(singlePattern);
    if (match) {
      items.push({ date: `${match[1]}, ${formatMonth(match[2])} ${Number(match[3])}`, label: cleanTeacherText(match[4]) });
    }
  }
  return items;
}

function kindFor(label) {
  if (/\bSTAR\b/i.test(label)) return 'assessment';
  if (/test|grammar|subtraction|addition/i.test(label)) return 'test';
  if (/due|money|rsvp/i.test(label)) return 'deadline';
  if (/no school|closed/i.test(label)) return 'holiday';
  if (/lego club/i.test(label)) return 'club';
  if (/hsa meeting/i.test(label)) return 'meeting';
  if (/dismissal/i.test(label)) return 'schedule change';
  if (/conference/i.test(label)) return 'conference';
  return 'school event';
}

function dateKey(value) {
  const match = String(value || '').match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s*(\d{1,2})/i);
  if (!match) return '';
  return `${MONTHS[match[1].replace('.', '').toLowerCase()]}-${Number(match[2])}`;
}

function topicKey(value) {
  const label = String(value || '').toLowerCase();
  const patterns = [
    ['star', /\bstar\b/], ['mass-communication', /mass.*communication|communication.*mass/],
    ['communication-folder', /communication folder/], ['mass', /\bmass\b/],
    ['stationery', /stationa(?:ry|ery).*money/], ['pretzel', /pretzel/], ['dress-down', /dress down/],
    ['lego', /lego club/], ['hsa', /hsa.*meeting/], ['picture', /picture day/], ['closed', /no school|closed/],
    ['dismissal', /dismissal/], ['conference', /conference/], ['dance', /welcome back dance/],
    ['chick-fil', /chick[-\\s]?fil[-\\s]?a/], ['flag-football', /flag football/],
    ['door-decorating', /door decorating/], ['winter-uniform', /winter (?:uniform|dress code)/],
    ['progress-report', /progress report/], ['raise-right', /raise right/],
    ['student-council', /student council/], ['red-ribbon', /red ribbon/],
    ['halloween', /halloween/], ['birthday-party', /birthday party/],
    ['schwartz', /schwartz/], ['spelling', /spelling/],
    ['subtraction', /subtraction/], ['grammar', /grammar|types of sentences/], ['addition', /addition/],
  ];
  return patterns.find(([, pattern]) => pattern.test(label))?.[0]
    || label.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(word => word.length > 3).slice(0, 3).join('-');
}

function mergeTeacherEvents(existing, incoming, source, { now = new Date() } = {}) {
  const newKeys = new Set(incoming.map(item => `${dateKey(item.date)}:${topicKey(item.label)}`));
  const uniqueTopicKeys = new Set(incoming.filter(item => topicKey(item.label) === 'conference').map(item => topicKey(item.label)));
  const nowMs = new Date(now).getTime(), historyFloor = nowMs - (TEACHER_EVENT_HISTORY_DAYS * 86400000);
  const kept = existing.filter(item => {
    const key = `${dateKey(item.date)}:${topicKey(item.label)}`;
    if (newKeys.has(key)) return false;
    if (item.source === source) {
      const when = eventTime(item.date, new Date(now));
      // Discard old invalid test weekdays even within the historical lookback.
      if (source === 'teacher-tests' && !teacherTestDateMatchesWeekday(item, when)) return false;
      return Number.isFinite(when) && when < nowMs && when >= historyFloor;
    }
    return !uniqueTopicKeys.has(topicKey(item.label));
  });
  return [...kept, ...incoming.map(item => ({ ...item, kind: item.kind || kindFor(item.label), source }))]
    .sort((a, b) => eventTime(a.date, new Date(now)) - eventTime(b.date, new Date(now)));
}

function mergeUploadedEvents(existing, uploaded) {
  const incomingByKey = new Map();
  for (const item of uploaded.importantDates) {
    const event = { ...item, source: 'uploaded-notice' };
    const key = `${dateKey(event.date)}:${String(event.label || '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ')}`;
    const current = incomingByKey.get(key);
    if (current) {
      const sourceDocuments = [...new Set([...(current.sourceDocuments || []), current.sourceDocument, ...(event.sourceDocuments || []), event.sourceDocument].filter(Boolean))];
      incomingByKey.set(key, { ...event, sourceDocuments });
    } else incomingByKey.set(key, event);
  }
  const incoming = [...incomingByKey.values()];
  const incomingKeys = new Set(incoming.map(item => `${dateKey(item.date)}:${topicKey(item.label)}`));
  const replacementKeys = new Set(uploaded.replacements.map(item => `${dateKey(item.date)}:${item.topic}`));
  const kept = existing.filter(item => {
    if (item.source === 'uploaded-notice') return false;
    // An undated, older teacher Home entry cannot reintroduce a calendar date
    // explicitly superseded by the user's newer reviewed weekly planner.
    if (supersededByReviewedPlanner(item, uploaded)) return false;
    const key = `${dateKey(item.date)}:${topicKey(item.label)}`;
    return !incomingKeys.has(key) && !replacementKeys.has(key);
  });
  return [...kept, ...incoming].sort((a, b) => {
    const dateDifference = eventTime(a.date) - eventTime(b.date);
    if (dateDifference) return dateDifference;
    return Number(b.source === 'uploaded-notice') - Number(a.source === 'uploaded-notice');
  });
}

function mergeUploadedText(existing, incoming, previousTopics = []) {
  const uploadedTopics = new Set([...previousTopics, ...incoming.map(item => item.topic)]);
  const kept = existing.filter(text => !uploadedTopics.has(topicKey(text)));
  return [...new Set([...incoming.map(item => item.text), ...kept])];
}

function eventTime(value, now = new Date()) {
  const match = String(value || '').match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s*(\d{1,2})/i);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const month = MONTHS[match[1].replace('.', '').toLowerCase()];
  let year = now.getUTCFullYear();
  if (now.getUTCMonth() >= 7 && month <= 5) year += 1;
  if (now.getUTCMonth() <= 5 && month >= 7) year -= 1;
  return Date.UTC(year, month, Number(match[2]));
}

function upsertSubject(subjects, matcher, next) {
  const index = subjects.findIndex(item => matcher.test(item.subject || ''));
  if (index >= 0) subjects[index] = next;
  else subjects.push(next);
}


function readableList(items) {
  if (!items.length) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`;
}

function readUploadedNotices() {
  const uploaded = JSON.parse(readFileSync(UPLOADED_NOTICES_PATH, 'utf8'));
  validateUploadedNoticePolicy(uploaded);
  if (!uploaded.lastIntegratedAt || Number.isNaN(Date.parse(uploaded.lastIntegratedAt))) {
    throw new Error('Uploaded notices metadata is incomplete.');
  }
  for (const field of ['documents', 'importantDates', 'reminders', 'parentNotices', 'replacements']) {
    if (!Array.isArray(uploaded[field])) throw new Error(`Uploaded notices is missing the ${field} array.`);
  }
  const documentIds = new Set(uploaded.documents.map(document => document.id));
  if (documentIds.size !== uploaded.documents.length || [...documentIds].some(id => !id)) {
    throw new Error('Uploaded notice document IDs must be present and unique.');
  }
  for (const item of uploaded.importantDates) {
    if (!item.date || !dateKey(item.date) || !item.label || !documentIds.has(item.sourceDocument)) {
      throw new Error(`Uploaded notice event is incomplete: ${item.label || item.date || 'unknown event'}.`);
    }
  }
  for (const field of ['reminders', 'parentNotices']) {
    for (const item of uploaded[field]) {
      if (!item.text || !item.topic || !documentIds.has(item.sourceDocument)) {
        throw new Error(`Uploaded ${field} entry is incomplete.`);
      }
    }
  }
  for (const item of uploaded.replacements) {
    if (!item.topic || !item.date || !dateKey(item.date)) throw new Error('Uploaded notice replacement is incomplete.');
  }
  return uploaded;
}

checkpoint('notices');
const uploadedNotices = readUploadedNotices();
checkpoint('fetch');
const results = await Promise.allSettled(PAGE_PATHS.map(([path, title]) => fetchPage(path, title)));
const failure = results.find(result => result.status === 'rejected');
if (failure) {
  checkpoint('fetch');
  throw failure.reason;
}
const fetched = results.map(result => result.value);
checkpoint('home');
const pages = Object.fromEntries(fetched.map(page => [page.title, page]));

const homeLines = pages.Home.lines;
const homeEvents = parseDatedLines(homeLines).map(item => ({ ...item, source: 'teacher-home' }));
const specials = parseTeacherSpecials(homeLines);
if (homeEvents.length < 8 || specials.length !== 5) {
  throw new Error('Teacher Home page did not contain a complete event and specials snapshot.');
}
if (homeEvents.some(item => !dateKey(item.date))) {
  throw new Error('Teacher Home page contained an unreadable event date.');
}

checkpoint('homework');
const homework = actionableTeacherHomeworkRows(parseHomework(pages.Homework.lines));
function readCurrentReading() {
  try {
    return parseReadingWork(pages['Reading Work'].lines, scan.reading);
  } finally {
    checkpoint('reading-work');
  }
}
const { stories, sightWords, phonics, vocabulary, wordStructure, comprehension } = readCurrentReading();
checkpoint('tests');
const parsedTestItems = parseDatedLines(pages.Tests.lines).map(item => ({ ...item, kind: 'test', source: 'teacher-tests' }));
if (parsedTestItems.length < 2) throw new Error('Tests page did not contain enough dated tests to publish safely.');
// Preserve the scanned original source hashes, but never promote a mismatched
// weekday/date as a present-year test. Absence of such tests must not prevent
// safe Homework, teacher-page or verified curriculum publication.
const testItems = parsedTestItems.filter(item =>
  teacherTestDateMatchesWeekday(item, eventTime(item.date)));
const withheldTestItems = parsedTestItems.filter(item =>
  !teacherTestDateMatchesWeekday(item, eventTime(item.date)));
if (withheldTestItems.length) console.warn('Withheld teacher Tests entries with conflicting weekday/date:',
  withheldTestItems.map(item => item.date + ' — ' + item.label).join('; '));

checkpoint('religion');
const religionLines = teacherContentLines(pages.Religion.lines, 'Religion');
const weeklySpelling = pages['Weekly Spelling List'];
const spellingLines = [
  ...teacherContentLines(weeklySpelling.lines, 'Weekly Spelling List')
    .filter(line => !line.startsWith('Official spelling word: ')),
  ...(weeklySpelling.spellingList?.words.length
    ? [`Teacher-posted spelling words (page undated): ${weeklySpelling.spellingList.words.join(', ')}`]
    : []),
];
if (!religionLines.some(line => /^Unit\s/i.test(line)) || !religionLines.some(line => /^Chapter\s/i.test(line))) {
  throw new Error('Religion page did not contain the expected unit and chapter material.');
}

checkpoint('build-curriculum');
const normalizedSource = fetched.map(page => `${page.title}\n${page.lines.join('\n')}`).join('\n\n');
const digest = createHash('sha256').update(normalizedSource).digest('hex');
const sourceHash = `teacher-pages-${digest.slice(0, 20)}`;
const uploadedNoticeHash = `uploaded-notices-${createHash('sha256').update(JSON.stringify(uploadedNotices)).digest('hex').slice(0, 20)}`;
const checkedAt = new Date().toISOString();
const teacherSourcePages = fetched.map(page => ({
  title: page.title,
  url: page.url,
  checkedAt,
  contentHash: createHash('sha256').update(page.lines.join('\n')).digest('hex'),
  lines: page.lines,
}));
const data = JSON.parse(readFileSync(DATA_PATH, 'utf8'));
const pack = data.pack || {};
const previousPackSnapshot = structuredClone(pack);
const previousCurrentPipeline = pack.contentPipeline ? structuredClone(pack.contentPipeline) : null;
const previousReviewPipeline = pack.recentReviewPipeline ? structuredClone(pack.recentReviewPipeline) : null;
const observedTeacherWeek=schoolWeekLabel(new Date(checkedAt));
const priorHomeworkSourceHash=data.sourcePages?.find(page=>page.title==='Homework')?.contentHash||'';
const currentHomeworkSourceHash=teacherSourcePages.find(page=>page.title==='Homework')?.contentHash||'';
const homeworkPostingWeek=preservedPostingWeek({
  observedWeek:observedTeacherWeek,
  previousWeek:previousPackSnapshot.teacherPostingWeekLabel||previousPackSnapshot.weekLabel,
  previousFingerprint:priorHomeworkSourceHash,
  currentFingerprint:currentHomeworkSourceHash,
});
// An undated spelling list is NOT newly posted when a Monday rescan sees the
// same old words. Track the actual word list independently of Homework or
// Calendar week, including a conservative upgrade from the old pack format.
const spellingWords=weeklySpelling.spellingList?.words||[];
const wordDigest=words=>words.length?createHash('sha256').update(JSON.stringify(words)).digest('hex'):'';
const spellingWordsHash=wordDigest(spellingWords);
const priorSpellingNotes=previousPackSnapshot.subjects?.find(row=>row.subject==='Spelling / Handwriting')?.studyNotes||[];
const legacySpellingNote=priorSpellingNotes.find(note=>/^Teacher-posted spelling words \(page undated\):/i.test(note));
const legacySpellingWords=legacySpellingNote
  ?legacySpellingNote.slice(legacySpellingNote.indexOf(':')+1).split(',').map(word=>word.trim().toLowerCase()).filter(Boolean)
  :[];
const previousSpellingWordsHash=previousPackSnapshot.spellingListProvenance?.wordsHash||wordDigest(legacySpellingWords);
const spellingPostingWeek=preservedPostingWeek({
  observedWeek:observedTeacherWeek,
  previousWeek:previousPackSnapshot.spellingListProvenance?.weekLabel||
    previousPackSnapshot.teacherPostingWeekLabel||previousPackSnapshot.weekLabel,
  previousFingerprint:previousSpellingWordsHash,
  currentFingerprint:spellingWordsHash,
});
const spellingWordsUnchanged=!!spellingWordsHash&&previousSpellingWordsHash===spellingWordsHash;

const contentChanged = pack.sourceHash !== sourceHash || pack.uploadedNoticeHash !== uploadedNoticeHash;
const capturedAt = contentChanged ? checkedAt : (data.sourceCapturedAt || pack.sourceCapturedAt || checkedAt);

const subjects = Array.isArray(pack.subjects) ? [...pack.subjects] : [];
// Teacher Tests pages retain expired exams. Select only future dated tests so
// yesterday's spelling/grammar focus never replaces tomorrow's study guide.
const currentTests = upcomingTeacherTests(testItems, checkedAt, item => eventTime(item.date, new Date(checkedAt)));
const grammarTest = currentTests.find(item => /grammar|types of sentences/i.test(item.label));
const phonicsTest = currentTests.find(item => /^phonics\b/i.test(item.label));
upsertSubject(subjects, /Reading \/ ELA/i, {
  subject: 'Reading / ELA',
  topics: [
    ...stories.map(story => `Story: ${story}`),
    ...(sightWords ? [`Sight words: ${sightWords}`] : []),
    ...(phonics ? [`Phonics: ${phonics.replace(/2 letter/i, '2-letter')}`] : []),
    ...(phonicsTest ? [`Phonics: ${phonicsTest.label.match(/\(([^)]+)\)/)?.[1] || phonicsTest.label} (test ${phonicsTest.date})`] : []),
    ...(vocabulary ? [`Vocabulary: ${vocabulary}`] : []),
    ...(wordStructure ? [`Word structure: ${wordStructure.replace(/\bcvc\b/gi, 'CVC')}`] : []),
    ...(grammarTest ? [`Grammar: ${grammarTest.label.match(/\(([^)]+)\)/)?.[1] || grammarTest.label} (test ${grammarTest.date})`] : []),
  ],
  studyNotes: comprehension
    ? [`Reading comprehension: ${comprehension}`]
    : ['The current Reading Work page does not list a reading-comprehension skill.'],
});

const spellingTests = currentTests.filter(item => /spelling/i.test(item.label));
upsertSubject(subjects, /Spelling/i, {
  subject: 'Spelling / Handwriting',
  topics: spellingTests.length
    ? spellingTests.map(item => `${item.date} test focus: ${item.label.replace(/^Spelling\s*/i, '').replace(/\s*\/\s*Handwriting$/i, '').replace(/^\(([^)]+)\)$/, '$1')}`)
    : phonics ? [`Phonics: ${phonics}`] : [],
  studyNotes: spellingLines.length
    ? spellingLines
    : ['The Weekly Spelling List page currently has no word list posted.'],
});

const religionTopics = [];
const religionNotes = [];
for (const line of religionLines) {
  const segments = line.split(/\s*\*\s*/).map(item => item.trim()).filter(Boolean);
  if (segments[0]) religionTopics.push(segments[0]);
  religionNotes.push(...segments.slice(1));
}
const religionTest = currentTests.find(item => /^religion\b|\bfaith\b/i.test(item.label));
upsertSubject(subjects, /^Religion$/i, {
  subject: 'Religion',
  topics: [...religionTopics, ...(religionTest ? [religionTest.label] : [])],
  studyNotes: [
    ...religionNotes.map(note => cleanTeacherText(note
    .replace(/^\|+|\|+$/g, '')
    .replace(/---/g, ' — ')
    .replace(/\bhe tell us\b/i, 'he tells us')
    .replace(/\bresponsiblity\b/i, 'responsibility'))),
    ...(religionTest ? [`The Tests page lists ${religionTest.label} for ${religionTest.date}.`] : []),
  ],
});

const mathTest = currentTests.find(item => /subtraction|addition|math/i.test(item.label));
const mathHomework = homework.find(item => item.subject === 'Math');
upsertSubject(subjects, /^Math$/i, {
  subject: 'Math',
  topics: mathTest ? [mathTest.label] : [],
  studyNotes: [
    ...(mathTest ? [`The Tests page lists ${mathTest.label} for ${mathTest.date}.`] : []),
    ...(mathHomework ? [`The current Homework page assigns ${mathHomework.task}.`] : []),
  ],
});

upsertSubject(subjects, /^Specials$/i, { subject: 'Specials', topics: specials, studyNotes: [] });
pack.subjects = subjects;
pack.homework = homework;
const lunchResult = await refreshLunchPublication(pack, { now: new Date(checkedAt) });
console.log('Lunch source result:', JSON.stringify(lunchResult));

pack.vocabulary = teacherVocabularyTerms(vocabulary).map(term => ({
  subject: 'Reading / ELA',
  term,
  ...( /groom\. mammal/i.test(vocabulary) && ['groom','mammal'].includes(term) ? {sourceTerm:'groom. mammal',teachingInterpretation:'ABVM punctuation interpretation: two vocabulary words; original teacher text retained.'} : {}),
  meaning: 'Current Reading Work vocabulary word; the teacher page does not provide a definition.',
}));

const contentPipeline = buildGrade2ContentPipeline(pack, {
  generatedAt: checkedAt,
  sourceHash,
  sourcePages: teacherSourcePages,
  requirePageExactLineage: true,
  activeCurriculumFeatureFlags,
});
mergeGrade2StudyNotes(pack, contentPipeline);
const contentPipelineIssues = validateGrade2ContentPipeline(contentPipeline);
if (contentPipelineIssues.length) {
  throw new Error(`Generated Grade 2 content failed QA: ${JSON.stringify(contentPipelineIssues)}`);
}
const recentReviewPipeline = buildRecentReviewPipeline({
  previousCurrent: previousCurrentPipeline,
  previousReview: previousReviewPipeline,
  current: contentPipeline,
  now: checkedAt,
});
const reviewIssues = validateRecentReviewPipeline(recentReviewPipeline, { current: contentPipeline });
if (reviewIssues.length) throw new Error(`Recent review continuity failed QA: ${JSON.stringify(reviewIssues)}`);
const autopilotPlan = buildCurriculumCoveragePlan({
  pipeline: contentPipeline,
  sourcePages: teacherSourcePages,
  sourceHash,
  generatedAt: checkedAt,
});
if (outputPath) {
  writeCurriculumCoveragePlan(autopilotPlan, outputPath);
  console.log(`Curriculum Coverage Autopilot: ${autopilotPlan.unsupportedCount} unsupported skill(s); report=${outputPath}`);
}
pack.contentPipeline = contentPipeline;
pack.recentReviewPipeline = recentReviewPipeline;
pack.importantDates = mergeTeacherEvents(pack.importantDates || [], homeEvents, 'teacher-home', { now: checkedAt });
pack.importantDates = mergeTeacherEvents(pack.importantDates, testItems, 'teacher-tests', { now: checkedAt });
pack.importantDates = mergeUploadedEvents(pack.importantDates, uploadedNotices);
pack.reminders = mergeUploadedText(pack.reminders || [], uploadedNotices.reminders, pack.uploadedNoticeTopics?.reminders);
pack.parentNotices = mergeUploadedText(pack.parentNotices || [], uploadedNotices.parentNotices, pack.uploadedNoticeTopics?.parentNotices);
pack.uploadedNoticeTopics = {
  reminders: [...new Set(uploadedNotices.reminders.map(item => item.topic))],
  parentNotices: [...new Set(uploadedNotices.parentNotices.map(item => item.topic))],
};
pack.schemaVersion = 2;
pack.sourceHash = sourceHash;
pack.uploadedNoticeHash = uploadedNoticeHash;
pack.sourceCapturedAt = capturedAt;
pack.sourceCheckedAt = checkedAt;
pack.generatedAt = checkedAt;
// Calendar changes independently; unchanged undated teacher homework and
// spelling words retain their original posting-week provenance.
pack.teacherPostingWeekLabel = homeworkPostingWeek;
pack.spellingListProvenance = spellingWords.length ? {
  wordsHash: spellingWordsHash,
  weekLabel: spellingPostingWeek,
  firstObservedAt: spellingWordsUnchanged
    ? (previousPackSnapshot.spellingListProvenance?.firstObservedAt||data.sourceCapturedAt||checkedAt)
    : checkedAt,
  sourceUrl: weeklySpelling.url,
  dateProvided: false,
} : null;
pack.weekLabel = schoolWeekLabel(new Date(checkedAt), { calendarDisplay: true });
pack.summary = `Current Grade 2 teacher-site material: ${studyPackHomeworkSummary(homework)}. Upcoming tests include ${readableList(currentTests.slice(0, 4).map(item => `${item.label} on ${item.date}`))}. ${uploadedNotices.documents.length} uploaded school notices are integrated with the teacher pages.`;
pack.sourceSufficient = true;
pack.gaps = (pack.gaps || []).filter(item => !/source bridge|four-hour|does not show a date|spelling-word list|weekly spelling|reading work page leaves|teacher Tests weekday\/date conflict/i.test(item));
pack.gaps = [...new Set([...pack.gaps,
  'The public teacher Homework page does not show a date, so assignments are labeled as the current posting and refreshed daily.',
  ...(withheldTestItems.length ? ['Teacher Tests weekday/date conflict withheld from calendar and Test Prep: ' + withheldTestItems.map(item => item.date + ' — ' + item.label).join('; ')] : []),
  ...(spellingLines.length ? [] : ['The Weekly Spelling List page currently has no word list posted.']),
  ...(stories.length ? [] : ['The current Reading Work page leaves Stories blank.']),
  ...(vocabulary ? [] : ['The current Reading Work page leaves Vocab Words blank.']),
  ...(comprehension ? [] : ['The current Reading Work page leaves Reading Comprehension blank, so no comprehension target is invented.']),
])];

pack.schoolChangeFeed = buildSchoolChangeFeed({
  previousPack: previousPackSnapshot,
  currentPack: pack,
  generatedAt: checkedAt,
  sourceHash,
});
const changeFeedIssues = validateSchoolChangeFeed(pack.schoolChangeFeed);
if (changeFeedIssues.length) throw new Error(`School change feed failed QA: ${JSON.stringify(changeFeedIssues)}`);

data.source = 'ABVM Grade 2 public teacher pages and uploaded school notices';
data.delivery = 'verified';
data.syncPolicy = {
  scheduledAt: ['6:17 AM', '9:47 AM', '1:17 PM', '3:47 PM'],
  primaryAt: '6:17 AM',
  backupAt: '9:47 AM',
  timeZone: 'America/New_York',
  retriesPerSource: 3,
  source: `${SITE_ROOT}/home`,
};
data.sourceLastCheckedAt = checkedAt;
data.sourceLastSeenAt = checkedAt;
data.sourceCapturedAt = capturedAt;
data.freshnessHours = 0;
data.sourcePages = teacherSourcePages.map(({ lines: _lines, ...page }) => page);
data.uploadedNotices = {
  count: uploadedNotices.documents.length,
  latestIntegratedAt: uploadedNotices.lastIntegratedAt,
  documents: uploadedNotices.documents.map(({ id, label, receivedAt }) => ({ id, label, receivedAt })),
};
data.pack = pack;

if (process.argv.includes('--dry-run')) {
  console.log(JSON.stringify({
    checkedAt,
    contentChanged,
    sourceHash,
    uploadedNoticeHash,
    uploadedNoticeCount: uploadedNotices.documents.length,
    lunchDays: pack.lunchMenu?.map(item=>item.day)||[],
    homework,
    tests: testItems,
    curriculumAutopilot: {
      status: autopilotPlan.status,
      unsupportedCount: autopilotPlan.unsupportedCount,
      candidateIds: autopilotPlan.candidates.map(candidate => candidate.candidateId),
      activeCurriculumFeatureFlags,
      previewOutput: curriculumPreviewOutput || null,
    },
    curriculumContinuity: {
      reviewSkillCount: recentReviewPipeline.skills.length,
      reviewQuestionCount: recentReviewPipeline.questions.length,
      retentionDays: recentReviewPipeline.retentionDays,
    },
    schoolChanges: {
      changed: pack.schoolChangeFeed.changed,
      items: pack.schoolChangeFeed.items.map(row => row.text),
    },
  }, null, 2));
} else if (curriculumPreviewOutput) {
  writeFileSync(curriculumPreviewOutput, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  console.log(`Wrote candidate curriculum preview to ${curriculumPreviewOutput} with ${activeCurriculumFeatureFlags.length} explicit feature flag(s); production study pack was not changed.`);
} else {
  writeFileSync(DATA_PATH, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  console.log(`${contentChanged ? 'Updated' : 'Checked'} ${fetched.length} teacher pages and ${uploadedNotices.documents.length} uploaded notices; ${homework.length} homework items are current.`);
}
