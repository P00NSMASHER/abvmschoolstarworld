import {installHistoricalCalendarTests} from './helpers/historical-calendar-fixture.mjs';
import {test,expect} from "@playwright/test";
test.use({serviceWorkers:"block"});
const TIME=new Date("2026-10-08T12:00:00-04:00");
async function openStudy(page,width) {
  await installHistoricalCalendarTests(page);
  await page.clock.setFixedTime(TIME);
  await page.setViewportSize({width,height:width===320?740:852});
  // Each scenario already opens a new Study route with its fixed school date.
  // A second immediate navigation can race WebKit's async material loading.
  // Retain the original 15s ready-state and every subsequent visual assertion.
  await page.goto("/#study",{waitUntil:"domcontentloaded"});
  await expect(page.locator(".games-screen")).toHaveAttribute("data-study-state","ready",{timeout:15000});
}
async function noOverflow(page,width) {
  const r=await page.locator(".games-screen").evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth}));
  expect(r.scroll,JSON.stringify({width,r})).toBeLessThanOrEqual(r.client+1);
}
async function decoded(locator) {
  await expect(locator).toBeVisible();
  await expect.poll(()=>locator.evaluate(img=>img.complete&&img.naturalWidth>0),{timeout:15000}).toBe(true);
  await locator.evaluate(img=>img.decode());
}
async function capture(page,info,name,full=false) {
  if(full)await page.addStyleTag({content:".phone-app{display:block!important;height:auto!important;min-height:100vh!important;overflow:visible!important}.screen-stack,.games-screen{height:auto!important;overflow:visible!important}.bottom-nav{display:none!important}"});
  const path=info.outputPath(name+".png");
  await page.screenshot({path,fullPage:full,animations:"disabled"});
  // Preserve passed WebKit renders in the downloadable HTML report, not only
  // the ephemeral per-test output directory.
  await info.attach(name,{path,contentType:"image/png"});
}

test("real verified Test Prep has premium visuals and no clipped controls on iPhone",async({context},info)=>{
  // Each viewport must start with a fresh Study page. Navigating to the same
  // #study hash preserves the legitimately open Test Prep state in the SPA.
  test.setTimeout(120_000);
  for(const width of [320,375,390,402,430]) {
    const page=await context.newPage();
    await page.emulateMedia({reducedMotion:"reduce"});
    await openStudy(page,width);
    await expect(page.locator("[data-open-prep]")).toBeVisible();
    await page.locator("[data-open-prep]").click();
    await expect(page.locator(".prep-header")).toBeVisible();
    await expect(page.locator(".prep-topic-card > h3")).not.toBeEmpty();
    await expect(page.locator(".prep-test-choice")).not.toHaveCount(0);
    await decoded(page.locator(".prep-seal"));
    await decoded(page.locator(".prep-eagle"));
    await decoded(page.locator(".prep-test-choice[aria-pressed=true] img").first());
    const surfaces=await page.locator(".prep-header,.prep-topic-card,.prep-test-choice[aria-pressed=true],.prep-sheet > .prep-start").evaluateAll(nodes=>nodes.map(el=>({background:getComputedStyle(el).backgroundImage,border:getComputedStyle(el).borderColor})));
    for(const surface of surfaces)expect(surface.background,JSON.stringify(surface)).toContain("gradient");
    const buttons=await page.locator(".prep-back,.prep-test-choice[aria-pressed=true],.prep-start,.prep-guide").evaluateAll(nodes=>nodes.map(el=>{
      const box=el.getBoundingClientRect();return {left:box.left,right:box.right,height:box.height,scroll:el.scrollWidth,client:el.clientWidth};
    }));
    for(const box of buttons) {
      expect(box.height,JSON.stringify({width,box})).toBeGreaterThanOrEqual(44);
      expect(box.left,JSON.stringify({width,box})).toBeGreaterThanOrEqual(-1);
      expect(box.right,JSON.stringify({width,box})).toBeLessThanOrEqual(width+1);
      expect(box.scroll,JSON.stringify({width,box})).toBeLessThanOrEqual(box.client+1);
    }
    // A horizontal carousel may contain off-screen choices without making the
    // entire page overflow. Its own viewport must remain bounded and scrollable.
    const rail=await page.locator(".prep-test-choices").evaluate(el=>{
      const b=el.getBoundingClientRect();
      return {left:b.left,right:b.right,client:el.clientWidth,scroll:el.scrollWidth};
    });
    expect(rail.left).toBeGreaterThanOrEqual(-1);
    expect(rail.right).toBeLessThanOrEqual(width+1);
    expect(rail.client).toBeGreaterThan(150);
    await noOverflow(page,width);
    if(width===390) {
      await capture(page,info,"study-tools-prep-390-first");
      await capture(page,info,"study-tools-prep-390-full",true);
    }
    await page.close();
  }
});

test("native Test Prep, notes and guide history preserve verified interactions",async({page},info)=>{
  await openStudy(page,390);
  await page.locator("[data-open-prep]").click();
  const choice=page.locator(".prep-test-choice");
  await expect(choice.first()).toHaveAttribute("aria-pressed","true");
  if(await choice.count()>1){
    await choice.nth(1).click();
    await expect(page.locator(".prep-test-choice").nth(1)).toHaveAttribute("aria-pressed","true");
  }
  await page.locator("[data-close-prep]").click();
  await expect(page.locator(".study-game-grid > button")).toHaveCount(5);
  const notes=page.locator("details[data-study-notes]");
  await notes.locator(":scope > summary").focus();
  await page.keyboard.press("Enter");
  await expect(notes).toHaveAttribute("open","");
  await expect(notes.locator("[data-notes-source]")).toHaveCount(2);
  await notes.locator("[data-notes-source=saved]").click();
  await expect(notes.locator("[data-notes-source=saved]")).toHaveAttribute("aria-pressed","true");
  await notes.locator("[data-notes-source=weekly]").click();
  await expect(notes.locator("[data-notes-source=weekly]")).toHaveAttribute("aria-pressed","true");
  // A verified one-subject selection opens its reader directly; the subject
  // picker is deliberately hidden until the user goes back to subjects.
  const subjectCards=notes.locator(".notes-subject-browser:not([hidden]) [data-notes-subject]");
  const selectedPanel=notes.locator(".notes-reader:not([hidden]) .study-note-panel:not([hidden])");
  if(await subjectCards.count()) await subjectCards.first().click();
  else if(!(await selectedPanel.count())) {
    // No confirmed current-week notes is a valid empty state, not permission
    // to display old lessons as today's teacher-assigned work.
    await expect(notes.locator(".notes-subject-browser:not([hidden]) .study-tools-empty")).toBeVisible();
    await notes.locator("[data-notes-source=saved]").click();
    const savedCards=notes.locator(".notes-subject-browser:not([hidden]) [data-notes-subject]");
    if(await savedCards.count()) await savedCards.first().click();
  }
  await expect(selectedPanel).toHaveCount(1);
  await noOverflow(page,390);
  await notes.locator(":scope > summary").scrollIntoViewIfNeeded();
  await capture(page,info,"study-tools-notes-390-first");
  const history=page.locator("details[data-study-test-options]");
  await history.locator(":scope > summary").click();
  await expect(history).toHaveAttribute("open","");
  const guides=history.locator("[data-test-guide]");
  expect(await guides.count()).toBeGreaterThan(0);
  const heights=await guides.evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().height));
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  await noOverflow(page,390);
  await history.locator(":scope > summary").scrollIntoViewIfNeeded();
  await capture(page,info,"study-tools-history-390-first");
});

test("resource navigation remains accessible at 200% text and tablet size",async({page},info)=>{
  test.setTimeout(90_000);
  await openStudy(page,375);
  await page.locator("[data-open-prep]").click();
  await page.evaluate(()=>{const e=document.documentElement;e.style.fontSize=2*parseFloat(getComputedStyle(e).fontSize)+"px"});
  await noOverflow(page,375);
  for(const b of await page.locator(".prep-back,.prep-test-choice[aria-pressed=true],.prep-start,.prep-guide").evaluateAll(nodes=>nodes.map(el=>{
    const r=el.getBoundingClientRect();return {left:r.left,right:r.right,height:r.height};
  }))){
    expect(b.height,JSON.stringify(b)).toBeGreaterThanOrEqual(44);
    expect(b.left,JSON.stringify(b)).toBeGreaterThanOrEqual(-1);
    expect(b.right,JSON.stringify(b)).toBeLessThanOrEqual(376);
  }
  await page.evaluate(()=>{document.documentElement.style.fontSize=""});
  await page.locator("[data-close-prep]").click();
  await page.locator("details[data-study-notes] > summary").click();
  await page.evaluate(()=>{const e=document.documentElement;e.style.fontSize=2*parseFloat(getComputedStyle(e).fontSize)+"px"});
  await noOverflow(page,375);
  const heights=await page.locator("details[data-study-notes] > summary,.study-note-scope button,.study-note-subjects button").evaluateAll(nodes=>
    nodes.filter(el=>el.getClientRects().length>0&&getComputedStyle(el).visibility==="visible")
      .map(el=>el.getBoundingClientRect().height));
  expect(heights.length).toBeGreaterThanOrEqual(3);
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  await page.evaluate(()=>{document.documentElement.style.fontSize=""});
  for(const width of [820,1440]) {
    const tablet=await page.context().newPage();
    await openStudy(tablet,width);
    await expect(tablet.locator("[data-open-prep]")).toBeVisible();
    await tablet.locator("[data-open-prep]").click();
    await expect(tablet.locator(".prep-topic-card")).toBeVisible();
    await noOverflow(tablet,width);
    if(width===820)await capture(tablet,info,"study-tools-prep-ipad-820-first");
    await tablet.close();
  }
});
