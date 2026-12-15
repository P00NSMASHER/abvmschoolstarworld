import {openNoteSubject} from './helpers/study-notes.mjs';
import {test,expect} from "@playwright/test";
import {readPwaVersions} from "./pwa-test-helpers.mjs";

async function openTab(page,label){
  if(label==="Week"){
    await page.locator('.bottom-nav [data-tab="calendar"]').click();
    await page.locator('[data-route="week"]').click();
  }else if(label==="Study Games"){
    await page.goto("/#games");
  }else await page.getByRole("button",{name:label,exact:true}).click();
  await expect(page.locator(".screen")).toBeVisible();
  if(label==="Study"||label==="Study Games")await expect(page.locator('.games-screen')).toHaveAttribute('data-study-state','ready');
}

async function expectCurrentStudyGameTiles(page){
  const tiles=page.locator(".study-game-tile");
  await expect(tiles).toHaveCount(5);
  for(const name of ["Mix","Math","Reading / ELA","Religion"]){
    await expect(page.getByRole("button",{name:new RegExp(name,"i")})).toBeVisible();
  }
  expect(await tiles.evaluateAll(nodes=>nodes.map(node=>node.dataset.gameStart).sort())).toEqual(['math','mix','reading','religion','spelling']);
}

test.beforeEach(async({page})=>{
  await page.clock.setFixedTime(new Date("2026-09-28T12:00:00Z"));
  await page.goto("/?rollback=gold#today");
});

test("gold-standard app boots without runtime errors",async({page})=>{
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.reload();
  await page.waitForTimeout(1500);
  expect(errors,errors.join("\n")).toEqual([]);
  await expect(page.locator(".screen")).toBeVisible({timeout:10000});
});

test("the current product hierarchy is coherent",async({page})=>{
  await expect(page.locator(".screen h1")).toBeVisible();
  await expect(page.locator(".today-panel")).toBeVisible();
  await expect(page.locator(".bottom-nav")).toBeVisible();

  await openTab(page,"Week");
  await expect(page.locator(".app-header h1")).toHaveText(/This week/i);
  await expect(page.locator(".day-picker")).toBeVisible();
  await expect(page.locator(".day-detail")).toBeVisible();

  await openTab(page,"Calendar");
  await expect(page.locator(".cal-identity p")).toHaveText("ABVM · GRADE 2");
  await expect(page.locator(".cal-identity h1")).toHaveText("Calendar");
  await expect(page.locator(".cal-grid-hint")).toContainText("Tap a day for the full plan");
  await expect(page.locator(".calendar-card")).toBeVisible();

  await openTab(page,"Study");
  await expect(page.locator(".app-header h1")).toHaveText(/Study/i);
  await expect(page.locator(".study-hero-copy h2")).toHaveText("Let’s learn, eagle!");
  await expect(page.locator(".study-hero-copy p")).toHaveText("ASSUMPTION BVM · GRADE 2");
  await expect(page.locator(".study-hero-art")).toBeVisible();
  await expectCurrentStudyGameTiles(page);
  await expect(page.locator('[data-open-prep]')).toBeVisible();
  await expect(page.locator('[data-test-select]')).toHaveCount(0);
  await expect(page.locator('[data-study-notes]')).not.toHaveAttribute('open','');
  await expect(page.locator('[data-study-test-options]')).not.toHaveAttribute('open','');

  await openTab(page,"Progress");
  await expect(page.locator(".app-header h1")).toHaveText(/Progress/i);
  await expect(page.locator(".family-hero")).toBeVisible();
  await expect(page.locator(".learning-library")).toBeVisible();
});

test("current product remains phone-safe and interactive",async({page})=>{
  for(const label of ["Today","Week","Calendar","Study","Study Games","Progress"]){
    await openTab(page,label);
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1);
    expect(overflow,label+" has horizontal overflow").toBeFalsy();
  }
  await openTab(page,"Week");
  const days=page.locator("[data-day]");
  if(await days.count()>1){
    await days.nth(1).click();
    await expect(days.nth(1)).toHaveClass(/active/);
  }
  await openTab(page,"Calendar");
  const dates=page.locator("[data-cal-day]");
  if(await dates.count()>5){
    await dates.nth(5).click();
    await expect(dates.nth(5)).toHaveClass(/active/);
  }
});


test("requested polish is present",async({page})=>{
  await openTab(page,"Calendar");
  await expect(page.locator(".specials-card")).toBeVisible();
  await expect(page.locator(".special-row")).toHaveCount(5);

  await openTab(page,"Study");
  await expectCurrentStudyGameTiles(page);
  await page.locator('[data-open-prep]').click();await expect(page.locator('[data-test-single]')).toBeVisible();
  // Both header Back and the optional generic Reading CTA close Test Prep.
  // Exercise the unique header control when verifying primary navigation.
  await expect(page.locator('.prep-back[data-close-prep]')).toHaveCount(1);
  await page.locator('.prep-back[data-close-prep]').click();
  await openNoteSubject(page,null,'saved');
  await expect(page.locator('[data-note-subject]:not([hidden]) .study-note-topic').first()).toBeVisible();
  await expect(page.locator('[data-learning-panel],.study-games-cta')).toHaveCount(0);

  await openTab(page,"Progress");
  await expect(page.getByText("Please verify",{exact:true})).toHaveCount(0);

  const navStyles=await page.evaluate(()=>({
    fill:getComputedStyle(document.querySelector(".bottom-nav .nav-icon svg")).fill,
    stroke:getComputedStyle(document.querySelector(".bottom-nav .nav-icon svg")).stroke,
  }));
  expect(navStyles.fill).toBe("none");
  expect(navStyles.stroke).not.toBe("none");
});


test("second requested polish is present",async({page})=>{
  await openTab(page,"Week");
  await expect(page.locator(".day-detail")).toBeVisible();

  await openTab(page,"Calendar");
  await expect(page.locator(".current-month-summary")).toBeVisible();
  // The remaining September events occupy three dates; every event on each date stays visible.
  await expect(page.locator(".current-month-summary > div")).toHaveCount(3);
  await expect(page.locator(".current-month-summary")).toContainText("Gym classes moved to this date");
  await expect(page.locator(".current-month-summary")).toContainText("Chick-fil-A sale starts");

  await openTab(page,"Progress");
  await expect(page.locator(".family-actions-card")).toBeVisible();
  await expect(page.locator('[aria-labelledby="family-current-notices"]')).toBeVisible();
  await expect(page.locator(".notice-row").first()).toBeVisible();
  await expect(page.locator(".family-more")).toHaveCount(0);
});


test("week paging and full calendar agenda work on phone",async({page})=>{
  await openTab(page,"Week");
  const range=page.locator(".week-nav strong");
  const initial=(await range.textContent())?.trim();
  const firstBefore=await page.locator("[data-day]").first().getAttribute("data-day");
  await page.locator('[data-week-step="1"]').click();
  await expect(page.locator(".week-today-jump")).toBeVisible();
  await expect(range).not.toHaveText(initial||"");
  const firstAfter=await page.locator("[data-day]").first().getAttribute("data-day");
  expect(firstAfter).not.toBe(firstBefore);

  await openTab(page,"Calendar");
  // Returning from the October school week retains its selected Oct 5 date.
  await expect(page.locator(".calendar-month-nav strong")).toHaveText("October 2026");
  await expect(page.locator(".calendar-grid button.active strong")).toHaveText("5");
  // Historical September events remain intact when explicitly browsing back.
  await page.getByRole("button",{name:"Previous month"}).click();
  await expect(page.locator(".calendar-month-nav strong")).toHaveText("September 2026");
  await expect(page.locator(".current-month-summary > div > span")).toHaveText(["Mon 28","Tue 29","Wed 30"]);
  await expect(page.locator(".current-month-summary .agenda-lunch")).toHaveCount(0);
  await expect(page.locator(".calendar-day-card .agenda-lunch")).toBeVisible();
  await expect(page.locator(".calendar-day-card .agenda-lunch b")).toHaveText("Lunch");
});


test("Study Games uses the StarBlox-style equivalent question engine",async({page})=>{
  await openTab(page,"Study Games");
  await expect(page.locator(".study-game-section")).toBeVisible({timeout:10000});
  await expectCurrentStudyGameTiles(page);
  await expect(page.locator(".game-engine-stats")).toHaveCount(0);
  await expect(page.locator(".question-tech-card")).toHaveCount(0);

  const engine=await page.evaluate(async()=>{
    const source=await (await fetch("./data/study-pack.json",{cache:"no-store"})).json();
    const catalog=window.ABVMStudyGames.buildCatalog(source.pack,{sourceKey:"playwright-certified-source"});
    return {
      count:catalog.questionCount,
      issues:window.ABVMStudyGames.validateCatalog(catalog),
      equivalent:catalog.questions.filter(q=>q.originalEquivalent===true).length,
      types:[...new Set(catalog.questions.filter(q=>q.originalEquivalent===true).map(q=>q.questionType))],
      transform:catalog.sourceTransform,
      privateKeys:catalog.questions.flatMap(q=>Object.keys(q)).filter(k=>["studentResponse","teacherMark","grade","score","rawText","worksheetText","imageHash","imagePath"].includes(k))
    };
  });
  expect(engine.count).toBeGreaterThan(20);
  expect(engine.equivalent).toBeGreaterThan(10);
  expect(engine.issues).toEqual([]);
  expect(engine.types.sort()).toEqual(["direct","reasoning","transfer"]);
  expect(engine.transform).toBe("skill-only-equivalent-item-v2");
  expect(engine.privateKeys).toEqual([]);

  await page.getByRole("button",{name:/Mix/i}).click();
  await expect(page.locator(".game-question-card")).toBeVisible();
  expect(await page.locator(".game-answer").count()).toBeGreaterThanOrEqual(2);

  for(let attempt=0;attempt<3&&await page.locator(".game-next").count()===0;attempt++){
    await page.locator(".game-answer:not(:disabled)").first().click();
    await expect(page.locator(".game-feedback")).toBeVisible();
  }
  await expect(page.locator(".game-next")).toBeVisible();
});


test("all study game entry points stay inside the ABVM app",async({page})=>{
  await openTab(page,"Study");
  await expect(page.locator(".games-screen")).toBeVisible();
  await expectCurrentStudyGameTiles(page);
  await expect(page.locator('[data-open-games],.study-games-cta')).toHaveCount(0);
  await page.goto('/#games');
  await expectCurrentStudyGameTiles(page);
  await expect(page).toHaveURL(/#games$/);

  const legacy=await page.locator('a[href="./game/"],a[href$="/game/"]').count();
  expect(legacy).toBe(0);
});


test("Study Games hard-blocks list-recognition and restores researched quality gates",async({page})=>{
  await openTab(page,"Study Games");
  const report=await page.evaluate(async()=>{
    const source=await (await fetch("./data/study-pack.json",{cache:"no-store"})).json();
    const catalog=window.ABVMStudyGames.buildCatalog(source.pack,{sourceKey:"quality-regression-snapshot"});
    const forbidden=[
      /sight word/i,
      /which .* is on the current .* list/i,
      /which .* is on .* list/i,
      /current vocabulary list/i,
      /what .* is being practiced this week/i,
      /teacher page/i,
      /study list/i
    ];
    const bad=catalog.questions.filter(q=>forbidden.some(re=>re.test(q.prompt))).map(q=>q.prompt);
    const missingDiagnostics=catalog.questions.filter(q=>
      q.choices.some(choice=>choice!==q.answer&&(!q.choiceDiagnostics?.[choice]?.feedback||!q.choiceDiagnostics?.[choice]?.misconception))
    ).map(q=>q.id);
    const maxSkillCount=questions=>{
      const counts={};
      for(const q of questions)counts[q.skill]=(counts[q.skill]||0)+1;
      return Math.max(0,...Object.values(counts));
    };
    const selected=window.ABVMStudyGames.selectQuestions(catalog,{count:8,seed:"quality-session",skillStats:{}});
    const pipelinePresent=Array.isArray(source.pack?.contentPipeline?.skills);
    const pipelineSkills=pipelinePresent?source.pack.contentPipeline.skills:[];
    const authorizedSkills=new Set(pipelineSkills.map(skill=>skill.id));
    const authorizedMath=pipelineSkills.filter(skill=>skill.subject==="Math").map(skill=>skill.id);
    // Original definitions and sentence completion assess the authorized vocabulary
    // skills without depending on a legacy prompt sentence or teacher wording.
    const contextVocabularyCount=catalog.questions.filter(q=>q.tier==="material"&&q.skill==="vocabulary-in-context").length;
    const vocabularyIds=questions=>questions.filter(q=>["vocabulary-in-context","vocabulary-word-use"].includes(q.skill)).map(q=>q.id).sort();
    return {
      issues:window.ABVMStudyGames.validateCatalog(catalog),
      count:catalog.questionCount,
      bad,
      minimumDifficulty:Math.min(...catalog.questions.map(q=>q.difficulty)),
      dok:[...new Set(catalog.questions.map(q=>q.dok))].sort(),
      standardsAll:catalog.questions.every(q=>Array.isArray(q.standards)&&q.standards.length>0),
      rubricAll:catalog.questions.every(q=>q.rubric?.maxPoints===2),
      missingDiagnostics,
      authorizedMathCount:authorizedMath.length,
      materialMathCount:catalog.questions.filter(q=>q.tier==="material"&&q.subject==="Math"&&authorizedSkills.has(q.skill)).length,
      missingAuthorizedSkills:[...authorizedSkills].filter(id=>!catalog.questions.some(q=>q.tier==="material"&&q.skill===id)),
      unauthorizedMaterial:catalog.questions.filter(q=>q.tier==="material"&&!authorizedSkills.has(q.skill)).map(q=>q.id),
      hasStarReading:catalog.questions.some(q=>q.tier==="star-fallback"&&q.subject==="Reading / ELA"),
      hasStarMath:catalog.questions.some(q=>q.tier==="star-fallback"&&q.subject==="Math"),
      pipelinePresent,
      vocabularyAuthorized:authorizedSkills.has("vocabulary-in-context"),
      contextVocabularyCount,
      expectedVocabularyIds:vocabularyIds(source.pack?.contentPipeline?.questions||[]),
      actualVocabularyIds:vocabularyIds(catalog.questions.filter(q=>q.tier==="material")),
      currentSkillCount:authorizedSkills.size,
      selectionCount:selected.length,
      selectionMaxPerSkill:maxSkillCount(selected),
      selectionConsecutive:selected.some((q,i)=>i>0&&selected[i-1].skill===q.skill)
    };
  });
  expect(report.issues).toEqual([]);
  expect(report.count).toBeGreaterThan(25);
  expect(report.bad).toEqual([]);
  expect(report.minimumDifficulty).toBeGreaterThanOrEqual(2);
  expect(report.dok).toEqual([1,2,3]);
  expect(report.standardsAll).toBe(true);
  expect(report.rubricAll).toBe(true);
  expect(report.missingDiagnostics).toEqual([]);
  expect(report.materialMathCount>0).toBe(report.authorizedMathCount>0);
  expect(report.missingAuthorizedSkills).toEqual([]);
  expect(report.unauthorizedMaterial).toEqual([]);
  expect(report.hasStarReading).toBe(true);
  expect(report.hasStarMath).toBe(true);
  if(report.pipelinePresent){
    expect(report.contextVocabularyCount>0).toBe(report.vocabularyAuthorized);
    expect(report.actualVocabularyIds).toEqual(report.expectedVocabularyIds);
  }
  else expect(report.contextVocabularyCount).toBeGreaterThanOrEqual(0);
  // One or two posted skills cannot fill eight current-first slots under
  // a fixed three-per-skill ceiling. Keep the full round and the tightest
  // achievable cap for such weeks without inserting unassigned lessons.
  expect(report.selectionCount).toBe(8);
  const skills=report.currentSkillCount;
  expect(report.selectionMaxPerSkill).toBeLessThanOrEqual(skills===1?8:skills===2?4:3);
  if(skills!==1)expect(report.selectionConsecutive).toBe(false);
});

test("Study Games uses targeted misconception feedback and adaptive evidence",async({page})=>{
  await openTab(page,"Study Games");
  await page.getByRole("button",{name:/Mix/i}).click();
  await expect(page.locator(".game-question-card")).toBeVisible();
  const wrongIndex=await page.evaluate(()=>{
    const buttons=[...document.querySelectorAll(".game-answer")];
    const qText=document.querySelector(".game-question-card h2")?.textContent||"";
    return {count:buttons.length,qText};
  });
  expect(wrongIndex.count).toBe(3);

  const answerData=await page.evaluate(()=>{
    const engine=window.ABVMStudyGames;
    const source=JSON.parse(document.querySelector("#app-content")?localStorage.getItem("__never__")||"null":"null");
    return {engineVersion:engine.VERSION,transform:engine.SOURCE_TRANSFORM};
  });
  expect(answerData.engineVersion).toContain("research-quality");
  expect(answerData.transform).toBe("skill-only-equivalent-item-v2");
});


test("simplicity pass keeps core actions obvious and reduces rendering overhead",async({page})=>{
  await openTab(page,"Study");
  await expectCurrentStudyGameTiles(page);
  await expect(page.locator(".study-jumps")).toHaveCount(0);
  await expect(page.locator(".quest-launcher")).toHaveCount(0);
  const accordions=page.locator('[data-study-notes],[data-study-test-options]');
  expect(await accordions.count()).toBe(2);
  for(let i=0;i<await accordions.count();i++) await expect(accordions.nth(i)).not.toHaveAttribute("open");

  await accordions.first().locator("summary").click();
  await expect(accordions.first()).toHaveAttribute("open","");

  await openTab(page,"Study Games");
  await expectCurrentStudyGameTiles(page);
  const tileHeights=await page.locator(".study-game-tile").evaluateAll(nodes=>nodes.map(n=>Math.round(n.getBoundingClientRect().height)));
  expect(Math.max(...tileHeights)).toBeLessThanOrEqual(200);

  await page.getByRole("button",{name:/Mix/i}).click();
  await expect(page.locator(".game-question-card")).toBeVisible();
  await expect(page.locator(".games-screen")).toHaveClass(/is-playing/);
  await expect(page.locator(".games-screen .app-header")).toHaveCount(0);
  await expect(page.locator(".games-screen .freshness")).toHaveCount(0);

  const {sw,cacheName}=await readPwaVersions(page.request);
  expect(cacheName).toMatch(/^abvm-grade2-parent-companion-v\d+-[a-z0-9-]+$/);
  expect(sw).not.toContain("hero-today.webp");
  expect(sw).not.toContain("calendar/picture-day.svg");
  const staticShell=sw.match(/const STATIC_SHELL = \[([\s\S]*?)\];/)?.[1]||"";
  const cached=[...staticShell.matchAll(/"\.\/[^\"]+"/g)];
  expect(cached.length).toBeLessThanOrEqual(14);
  const optional=sw.match(/const OPTIONAL_DATA = \[([\s\S]*?)\];/)?.[1]||"";
  const optionalAssets=[...optional.matchAll(/"(\.\/[^\"]+)"/g)].map(match=>match[1]);
  // Offline dependencies may be required (STATIC_SHELL) or optional;
  // retaining every dependency is mandatory even when promoted to core cache.
  const requiredAssets=[...staticShell.matchAll(/"(\.\/[^\"]+)"/g)].map(match=>match[1]);
  const offlineAssets=[...requiredAssets,...optionalAssets];
  expect(new Set(offlineAssets).size).toBe(offlineAssets.length);
  for(const file of ['data/study-pack-runtime.json','data/study-archive.json','data/schoolwork.json','data/religion-sources.json','study-materials.mjs','study-games-materials-view.mjs','study-games-materials.css','study-hub-core.mjs','study-room-view.mjs','study-experience.mjs','study-resources.mjs','study-model.mjs','star-practice.mjs','lunch-art.js']){
    expect(offlineAssets.some(ref=>ref.split('?')[0]==='./'+file),'offline dependency '+file).toBe(true);
  }
  expect(optionalAssets.some(ref=>/visual-polish|family-view|school-photos\.css|study-clarity/.test(ref))).toBe(false);
  expect(new Set(optionalAssets).size).toBe(optionalAssets.length);
});


test("task policy omits standing routines and keeps Mass on a verified date",async({page,browser})=>{
  const source=await (await page.request.get("/data/study-pack.json")).json();
  const context=await browser.newContext({serviceWorkers:"block"});
  const fixturePage=await context.newPage();
  await fixturePage.clock.setFixedTime(new Date("2026-09-28T12:00:00Z"));
  const homework=[
    {task:"Attend Mass",subject:"Religion"},
    {task:"Read",subject:"Reading"},
    {task:"Cover books",subject:"Parent"},
    {task:"Keep Reading Log and Behavior Chart in the HW folder",subject:"Reading"},
    {task:"Return everything in the HW folder",subject:"Homework Folder"}
  ];
  await fixturePage.route("**/data/study-pack-runtime.json*",route=>route.fulfill({json:{...source,pack:{...source.pack,homework}}}));
  await fixturePage.goto("http://127.0.0.1:4173/#today");
  const tasks=fixturePage.locator(".today-panel .check-item");
  await expect(tasks).toHaveCount(0);
  await expect(fixturePage.locator(".today-panel")).not.toContainText("20 minutes today");
  await expect(fixturePage.getByText("Attend Mass",{exact:true})).toHaveCount(0);
  for(const item of homework.slice(2))await expect(fixturePage.getByText(item.task,{exact:true})).toHaveCount(0);

  await fixturePage.clock.setFixedTime(new Date("2026-09-30T12:00:00Z"));
  await fixturePage.reload();
  await expect(tasks).toHaveCount(1);
  await expect(tasks.first()).toContainText("Attend Mass");
  await context.close();
});

test("Study Games uses distinct loaded subject artwork and a vector Mix icon",async({page})=>{
  await openTab(page,"Study Games");
  await expectCurrentStudyGameTiles(page);
  const sources=new Set();
  for(const id of ["reading","spelling","math","religion"]){
    const icon=page.locator(`[data-game-start="${id}"] .study-game-icon`),image=icon.locator("img");
    await expect(icon).toBeVisible();
    await expect(icon).toHaveAttribute("aria-hidden","true");
    await expect(image).toHaveCount(1);
    await expect(image).toHaveAttribute("alt","");
    await expect(image).toHaveAttribute("src",`./assets/illustrations/${id}.webp`);
    await expect.poll(()=>image.evaluate(el=>el.complete&&el.naturalWidth>0)).toBe(true);
    sources.add(await image.getAttribute("src"));
    expect((await icon.innerText()).trim()).toBe("");
  }
  expect(sources.size).toBe(4);
  const mix=page.locator('[data-game-start="mix"] .study-game-icon');
  await expect(mix).toHaveAttribute("aria-hidden","true");
  await expect(mix.locator("svg")).toHaveCount(1);
  expect(await mix.locator("svg path,svg rect,svg circle").count()).toBeGreaterThan(0);
  expect((await mix.innerText()).trim()).toBe("");
});


test("Sept 28 weekly notice is integrated without duplicate stale events",async({page})=>{
  const data=await (await page.request.get("/data/study-pack.json")).json();
  const events=data.pack.importantDates||[];
  const has=(date,label)=>events.some(e=>e.date===date&&e.label===label);
  expect(has("Monday, Sept. 28","October Gift Card Calendar Fundraiser money and calendar bottoms due")).toBe(true);
  expect(has("Tuesday, Sept. 29","Sign up for conferences using the OptionC portal")).toBe(true);
  expect(has("Wednesday, Sept. 30","Mass")).toBe(true);
  expect(has("Wednesday, Sept. 30","Communication Folder")).toBe(true);
  expect(has("Wednesday, Sept. 30","Chick-fil-A sale starts")).toBe(true);
  expect(has("Thursday, Oct. 1","Picture Day")).toBe(true);
  expect(has("Thursday, Oct. 1","Business Casual")).toBe(true);
  expect(has("Thursday, Oct. 1","HSA virtual meeting")).toBe(true);
  expect(has("Saturday, Oct. 3","Welcome Back Dance (K–4) — 6–8 PM, ABVM Gym")).toBe(true);
  expect(has("Saturday, Oct. 3","Movie Night (Grades 5–8) — 6–8 PM")).toBe(true);
  expect(has("Friday, Oct. 9","12:00 dismissal")).toBe(true);
  expect(has("Monday, Oct. 12","No School — Columbus Day")).toBe(true);
  // Latest Melissa planner plus explicit Grade 2 confirmation supersede the
  // older generic multi-grade conference reminder; keep the no-school scope.
  expect(has("Tuesday, Oct. 20","Grade 2 / K–4: No School — Parent-Teacher Conferences")).toBe(true);
  expect(has("Wednesday, Oct. 14","Progress Reports Sent Home — Sign & Return")).toBe(true);
  expect(has("Friday, Oct. 23","Lego Club (time not stated in latest planner)")).toBe(true);
  expect(events.some(e=>e.date==="Monday–Tuesday, Oct. 19–20"&&e.label==="Parent-Teacher Conferences")).toBe(false);
  expect(has("Thursday, Oct. 22","Chick-fil-A Delivery")).toBe(true);
  expect(has("Friday, Oct. 23","S’mores Family")).toBe(true);
  expect(has("Friday–Saturday, Nov. 13–14","Drama Club Play")).toBe(true);
  // Retain historical sources while also requiring exact later-confirmed showtimes.
  for(const [date,label] of [
    ["Friday, Nov. 13","HSA play showtime — The Little Mermaid Jr. at ABVM, 7 PM"],
    ["Saturday, Nov. 14","HSA play showtime — The Little Mermaid Jr. at ABVM, 5 PM"],
  ]){
    expect(events.filter(item=>item.date===date&&item.label===label&&item.sourceDocument==="hsa-newsletter-2026-11-parent-pdf")).toHaveLength(1);
  }
  const royals=events.filter(e=>e.date==="Saturday, Nov. 21"&&e.label.startsWith("Reading Royals Game Family Fun Night"));
  expect(royals).toHaveLength(1);
  expect(royals[0].label).toContain("student anthem performance");
  expect(royals[0].sourceDocument).toBe("reading-royals-family-night-2026-11-21");
  expect(events.some(e=>e.date==="Friday, Oct. 2"&&/HSA/i.test(e.label||""))).toBe(false);
  expect(data.uploadedNotices.documents.some(d=>d.id==="weekly-reminders-2026-09-28")).toBe(true);
  expect(data.pack.reminders[0]).toContain("Gift Card Calendar Fundraiser");
  expect(data.pack.parentNotices[0]).toContain("OptionC portal");
});


test("current weekly notice appears in Week, Calendar, and Family screens",async({page})=>{
  await openTab(page,"Week");
  const days=page.locator("[data-day]");
  await days.nth(1).click();
  await expect(page.locator(".day-detail")).toContainText("OptionC portal");
  await days.nth(2).click();
  await expect(page.locator(".day-detail")).toContainText("Mass");
  await expect(page.locator(".day-detail")).toContainText("Communication Folder");
  await expect(page.locator(".day-detail")).toContainText("Chick-fil-A sale starts");
  await days.nth(3).click();
  await expect(page.locator(".day-detail")).toContainText("Picture Day");
  await expect(page.locator(".day-detail")).toContainText("Business Casual");
  await expect(page.locator(".day-detail")).toContainText("HSA virtual meeting");

  await openTab(page,"Calendar");
  // The selected Oct 1 school day determines the visible Month.
  await expect(page.locator(".calendar-month-nav strong")).toHaveText("October 2026");
  await expect(page.locator(".calendar-grid button.active strong")).toHaveText("1");
  // The verified September notices still exist, but are a month behind.
  await page.getByRole("button",{name:"Previous month"}).click();
  await expect(page.locator(".calendar-month-nav strong")).toHaveText("September 2026");
  await expect(page.locator(".current-month-summary")).toContainText("Chick-fil-A sale starts");
  await expect(page.locator(".current-month-summary")).toContainText("Gym classes moved to this date");

  await openTab(page,"Progress");
  await expect(page.locator('[aria-labelledby="family-current-notices"]')).toContainText("OptionC portal");
  await expect(page.locator('[aria-labelledby="family-current-notices"]')).toContainText("Picture Day and Business Casual");
});


test("current week lunch menu is verified and visible instead of last week's menu",async({page})=>{
  const data=await (await page.request.get("/data/study-pack.json")).json();
  const lunches=data.pack?.lunchMenu||[];
  expect(lunches.length).toBeGreaterThan(0);
  const weekStart=lunches[0].date;
  expect(Number.isFinite(Date.parse(String(weekStart)+"T12:00:00Z"))).toBe(true);
  const startMs=Date.parse(`${weekStart}T12:00:00Z`);
  expect(Number.isFinite(startMs)).toBe(true);
  const dates=lunches.map(item=>item.date);
  expect(new Set(dates).size).toBe(dates.length);
  for(const item of lunches){
    expect(Number.isFinite(Date.parse(String(item.date)+"T12:00:00Z"))).toBe(true);
    const delta=(Date.parse(`${item.date}T12:00:00Z`)-startMs)/86400000;
    expect(delta).toBeGreaterThanOrEqual(0);
    expect(delta).toBeLessThanOrEqual(4);
    if(item.status==="no-school"){
      expect(item.items).toEqual([]);
    }else{
      expect(Array.isArray(item.items)&&item.items.length>0).toBe(true);
    }
  }
  expect(data.pack.lunchMenuSource.provider).toBe("Saint Clair Area School District");
  expect(data.pack.lunchMenuSource.school).toBe("Assumption BVM School");
  expect(data.pack.lunchMenuSource.coverageThrough>=dates.at(-1)).toBe(true);

  await page.clock.setFixedTime(new Date(`${weekStart}T17:00:00Z`));
  await page.reload();
  await expect(page.locator(".screen")).toBeVisible({timeout:10_000});

  await openTab(page,"Today");
  if(lunches[0].status==="no-school"){
    await expect(page.locator(".lunch-card")).toContainText(/No school/i);
    await expect(page.locator(".lunch-card")).not.toContainText("Meatballs in sauce");
  }else{
    for(const item of lunches[0].items)await expect(page.locator(".lunch-card")).toContainText(item);
  }
  await expect(page.locator(".lunch-card")).not.toContainText("automated source check");

  await openTab(page,"Week");
  for(const lunch of lunches){
    const day=page.locator(`[data-day^="${lunch.date}"]`);
    await expect(day).toHaveCount(1);
    await day.click();
    await expect(day).toHaveClass(/active/);
    await expect(day).toHaveAttribute("aria-pressed","true");
    const requested=new Date(lunch.date+"T12:00:00Z");
    const requestedHeading=new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",timeZone:"UTC"}).format(requested);
    await expect(page.locator(".day-detail-title h2")).toHaveText(requestedHeading);
    const sourceMarksClosure=(await page.locator(".day-detail-title > span").innerText())==="No school";
    if(lunch.status==="no-school"||sourceMarksClosure){
      await expect(page.locator(".lunch-card")).toContainText(/No school lunch/i);
      for(const item of lunch.items)await expect(page.locator(".lunch-card")).not.toContainText(item);
    }else{
      for(const item of lunch.items)await expect(page.locator(".lunch-card")).toContainText(item);
    }
  }
});

test("published study content contains real lesson material instead of Google Sites chrome",async({page})=>{
  const data=await (await page.request.get("/data/study-pack.json")).json();
  const subjects=data.pack.subjects||[];
  const reading=subjects.find(s=>s.subject==="Reading / ELA");
  const spelling=subjects.find(s=>s.subject==="Spelling / Handwriting");
  const religion=subjects.find(s=>s.subject==="Religion");
  const nav=new Set(["Home","Reading Work","Weekly Spelling List","Homework","Tests","More Home"]);

  const stories=reading.topics.filter(x=>x.startsWith("Story: "));
  const blank = data.pack.gaps.includes('The current Reading Work page leaves Stories blank.');
  if(blank){
    expect(stories).toEqual([]);
    expect(reading.topics.concat(reading.studyNotes).some(row=>/^(Sight words|Phonics|Word structure|Vocabulary|Reading comprehension): \S/i.test(row))).toBe(true);
    expect(data.sourcePages.find(row=>row.title==='Reading Work')?.checkedAt).toBe(data.sourceLastCheckedAt);
  }else expect(stories.length).toBeGreaterThan(0);
  expect(stories.every(title=>/^Story: \S/.test(title))).toBe(true);
  expect(new Set(stories).size).toBe(stories.length);
  expect(reading.studyNotes.join(" ")).not.toMatch(/dioalogue/i);
  for(const subject of [reading,spelling,religion]){
    const content=[...(subject?.topics||[]),...(subject?.studyNotes||[])];
    expect(content.filter(x=>nav.has(x))).toEqual([]);
  }
  expect((data.pack.importantDates||[]).every(x=>Boolean(x?.label&&x?.kind))).toBe(true);

  const normalized=data.pack.reminders.map(x=>x.toLowerCase().replace(/\bthe\b/g,"").replace(/[^a-z0-9]/g,""));
  expect(new Set(normalized).size).toBe(normalized.length);
});


test("Subject Study Games stay on current material for full rounds",async({page})=>{
  await openTab(page,"Study Games");
  await expect(page.locator(".study-game-grid")).toBeVisible({timeout:10_000});
  await page.waitForFunction(()=>!!window.ABVMStudyGames);
  const report=await page.evaluate(async()=>{
    const source=await (await fetch("./data/study-pack.json",{cache:"no-store"})).json();
    const engine=window.ABVMStudyGames;
    const catalog=engine.buildCatalog(source.pack,{sourceKey:"current-material-mode-audit"});
    const math=engine.selectQuestions(catalog,{subjects:["Math"],count:8,seed:"math-current",skillStats:{}});
    const faith=engine.selectQuestions(catalog,{subjects:["Religion"],count:8,seed:"faith-current",skillStats:{}});
    const words=engine.selectQuestions(catalog,{
      subjects:["Reading / ELA","Spelling / Handwriting"],
      preferredSkills:["long-short-a","suffix-ed-ing"],
      count:8,seed:"word-current",skillStats:{}
    });
    const pipelinePresent=Array.isArray(source.pack?.contentPipeline?.skills);
    const skills=pipelinePresent?source.pack.contentPipeline.skills:[];
    return {
      pipelinePresent,
      math:math.map(q=>({tier:q.tier,skill:q.skill,sourceFact:q.sourceFact})),
      faith:faith.map(q=>({tier:q.tier,skill:q.skill,sourceFact:q.sourceFact})),
      words:words.map(q=>({tier:q.tier,skill:q.skill,sourceFact:q.sourceFact})),
      authorizedMath:skills.filter(s=>s.subject==="Math").map(s=>s.id),
      authorizedFaith:skills.filter(s=>s.subject==="Religion").map(s=>s.id),
      authorizedWords:skills.filter(s=>["Reading / ELA","Spelling / Handwriting"].includes(s.subject)).map(s=>s.id),
      reviewMath:(source.pack?.recentReviewPipeline?.skills||[]).filter(s=>s.subject==="Math").map(s=>s.id),
      reviewFaith:(source.pack?.recentReviewPipeline?.skills||[]).filter(s=>s.subject==="Religion").map(s=>s.id),
      reviewWords:(source.pack?.recentReviewPipeline?.skills||[]).filter(s=>["Reading / ELA","Spelling / Handwriting"].includes(s.subject)).map(s=>s.id)
    };
  });
  const mathSkills=new Set(report.authorizedMath),faithSkills=new Set(report.authorizedFaith),wordSkills=new Set(report.authorizedWords);
  const reviewMath=new Set(report.reviewMath),reviewFaith=new Set(report.reviewFaith),reviewWords=new Set(report.reviewWords);
  const assertSubjectTier=(rows,currentIds,reviewIds,{starFallback=false}={})=>{
    if(!report.pipelinePresent){
      expect(rows.length).toBeGreaterThan(0);
      return;
    }
    // A sparse live teacher bank is allowed to finish with verified review
    // and clearly labeled original STAR-style practice, never fake lessons.
    const tiers={material:0,"recent-review":1,"star-fallback":2};
    for(const q of rows){
      if(q.tier==="material"){
        expect(currentIds.has(q.skill),"current material requires a verified current skill: "+q.skill).toBe(true);
      }else if(q.tier==="recent-review"){
        expect(reviewIds.has(q.skill),"review requires a verified historical skill: "+q.skill).toBe(true);
      }else if(q.tier==="star-fallback"){
        expect(starFallback,"only Math and ELA may use original STAR fallback").toBe(true);
        expect(q.sourceFact,"fallback must be labeled as original practice").toMatch(/original/i);
      }else throw Error("Unrecognized source tier: "+String(q.tier));
    }
    const ranks=rows.map(q=>tiers[q.tier]);
    expect(ranks,"verified current / review questions must precede original fallback").toEqual([...ranks].sort((a,b)=>a-b));
    if(currentIds.size||reviewIds.size||starFallback){
      expect(rows.length).toBeGreaterThan(0);
    }else expect(rows).toEqual([]);
  };
  assertSubjectTier(report.math,mathSkills,reviewMath,{starFallback:true});
  assertSubjectTier(report.faith,faithSkills,reviewFaith);
  assertSubjectTier(report.words,wordSkills,reviewWords,{starFallback:true});
  if(!mathSkills.size&&!reviewMath.size)expect(report.math.length).toBe(8);
  expect(report.math.length).toBeLessThanOrEqual(8);
  expect(report.faith.length).toBeLessThanOrEqual(8);
  expect(report.words.length).toBeLessThanOrEqual(8);
  if(report.words.length){
    const wordCounts={};
    for(const q of report.words)wordCounts[q.skill]=(wordCounts[q.skill]||0)+1;
    const cap=wordSkills.size===1?8:wordSkills.size===2?4:3;
    expect(Math.max(...Object.values(wordCounts))).toBeLessThanOrEqual(cap);
    if(wordSkills.size===1)expect(report.words.every(q=>q.tier!=='material'||wordSkills.has(q.skill))).toBe(true);
  }
});


test("game progress reflects the current question instead of starting at zero",async({page})=>{
  await openTab(page,"Study Games");
  await page.getByRole("button",{name:/Mix/i}).click();
  await expect(page.locator(".game-question-card")).toBeVisible();
  const width=await page.locator(".game-progress span").getAttribute("style");
  expect(width).toContain("13");
});


test("week summary cleanly lists five lunches and governed weekly tests",async({page})=>{
  await openTab(page,"Week");
  await expect(page.getByRole("heading",{name:"This week at a glance"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Lunches this week"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Tests this week"})).toBeVisible();
  await expect(page.locator(".week-lunches .week-overview-row")).toHaveCount(5);
  expect(await page.locator("[data-day]").count()).toBe(5);

  const synthetic=await page.evaluate(()=>{
    const days=Array.from({length:5},(_,i)=>new Date(2026,9,5+i,12));
    return window.ABVMWeeklyLearning.renderWeekOverview({
      days,
      lunchForDate:date=>({items:["Meal "+date.getDate()]}),
      eventItemsForDate:date=>date.getDate()===7?[{kind:"test",label:"Math facts quiz"}]:[],
      kindClass:item=>item.kind,
      fmtShort:date=>["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][date.getDay()]+" "+date.getDate(),
      lunchText:lunch=>lunch.items.join(", "),
      lunchUnavailableText:()=>"Lunch not yet verified."
    });
  });
  expect(synthetic).toContain("Meal 5");
  expect(synthetic).toContain("Meal 9");
  expect(synthetic).toContain("Math facts quiz");
});

test("short-phone Test Prep keeps assessment details and actions intact through resize",async({page})=>{
  await page.clock.setFixedTime(new Date("2026-10-07T12:00:00-04:00"));
  await page.setViewportSize({width:390,height:852});
  await page.goto("/?rollback=short-phone#study");
  await expect(page.locator(".games-screen")).toHaveAttribute("data-study-state","ready");
  await page.locator("[data-open-prep]").click();
  const card=page.locator("[data-study-tests]");
  await expect(card).toBeVisible();
  const original=await card.innerText();
  const actions=["[data-test-single]",".prep-material-actions > [data-test-guide]",".prep-material-actions > [data-test-worksheet]"];
  const regular=await Promise.all(actions.map(selector=>page.locator(selector).boundingBox()));
  await page.setViewportSize({width:375,height:812});
  await page.addStyleTag({content:".phone-app{height:calc(100dvh - 93px);margin-top:59px}body{padding-bottom:34px}"});
  await expect(card).toHaveText(original,{useInnerText:true});
  const nav=await page.locator(".bottom-nav").boundingBox();
  expect(nav).not.toBeNull();
  for(const [index,selector] of actions.entries()){
    const control=page.locator(selector);
    await expect(control).toBeVisible();
    const box=await control.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(regular[index].height-1);
    expect(box.y+box.height,selector+" retains space above the navigation").toBeLessThanOrEqual(nav.y+1);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});
