import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalogMeals} from '../scripts/lunch-publication.mjs';
const data = name => JSON.parse(readFileSync(new URL('../pages/data/'+name, import.meta.url), 'utf8'));
test('December has 17 verified school lunch days and 6 closed weekdays, in both catalog and app date lookup', () => {
 const december = m => m.date.startsWith('2026-12');
 const rows = catalogMeals().filter(december);
 assert.equal(rows.length, 23);
 assert.equal(rows.filter(x=>x.status==='no-school').length, 6);
 const pack=data('study-pack.json').pack;
 const live=new Map([...pack.lunchArchive,...pack.lunchMenu].filter(december).map(row=>[row.date,row]));
 assert.equal(live.size,23);
 for(const row of rows) {
  const shown=live.get(row.date);
  assert.ok(shown,row.date);
  assert.deepEqual(shown.items,row.items);
  assert.equal(shown.status,row.status);
  assert.equal(shown.sourceId,row.sourceId);
 }
 assert.deepEqual(live.get('2026-12-02').items,['Pasta / meatballs','WG roll','Cheese','Steamed carrots','Fruit']);
 assert.ok(live.get('2026-12-23').items.length>0,'noon dismissal still serves lunch per published menu');
});

import {hasTeacherHomeHeading,parseTeacherSpecials} from '../scripts/teacher-page-parsers.mjs';
test('official Grade 2 home heading and partial specials are parsed without inventing Friday', () => {
 assert.ok(hasTeacherHomeHeading(['Grade 2--Mrs. Benulis']));
 assert.ok(hasTeacherHomeHeading(["Mrs. Benulis's ABVM Grade 2"]));
 assert.ok(!hasTeacherHomeHeading(['Grade 2--Mrs. Someone Else']));
 const rows=['Specials Schedule:','Monday: Computer; Library','Tuesday: Music','Wednesday: Mass','Thursday: Gym'];
 assert.deepEqual(parseTeacherSpecials(rows),[...rows.slice(1),'Friday: Not listed by teacher']);
 assert.deepEqual(parseTeacherSpecials([...rows,'Friday: Library']),[...rows.slice(1),'Friday: Library']);
 assert.deepEqual(parseTeacherSpecials(rows.filter(r=>!r.startsWith('Tuesday'))),[]);
 assert.deepEqual(parseTeacherSpecials([...rows,'Monday: Gym']),[]);
});
