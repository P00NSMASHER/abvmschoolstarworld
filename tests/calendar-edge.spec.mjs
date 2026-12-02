import {test,expect} from "@playwright/test";

async function openCalendar(page){
  await page.goto("/#calendar");
  await expect(page.locator(".calendar-card")).toBeVisible({timeout:10_000});
}
function day(page,isoDate){return page.locator('[data-cal-day^="'+isoDate+'"]')}
async function openSeptemberCalendar(page){
  await page.clock.setFixedTime(new Date("2026-09-15T16:00:00Z"));
  await openCalendar(page);
}

test("busy Sept 30 keeps all independently verified events visible",async({page})=>{
  await openSeptemberCalendar(page);
  const button=day(page,"2026-09-30");
  await expect(button).toBeVisible();
  await button.click();
  const card=page.locator(".calendar-day-card");
  await expect(card).toContainText("Mass");
  await expect(card).toContainText("Communication Folder");
  await expect(card).toContainText("Chick-fil-A sale starts");
});

test("multi-day STAR range applies at both ends",async({page})=>{
  await openSeptemberCalendar(page);
  for(const iso of ["2026-09-21","2026-09-25"]){
    const button=day(page,iso);await button.click();
    await expect(page.locator(".calendar-day-card")).toContainText(/STAR testing/i);
  }
});

test("regular date gives a calm empty state",async({page})=>{
  await openSeptemberCalendar(page);
  const button=day(page,"2026-09-14");
  await button.click();
  await expect(page.locator(".calendar-day-card")).toBeVisible();
  await expect(page.locator(".calendar-empty")).toContainText(/No special school events/i);
});

test("current-month summary stays compact and excludes the lunch ledger",async({page})=>{
  await openSeptemberCalendar(page);
  const summary=page.locator(".current-month-summary");
  await expect(summary).toBeVisible();
  await expect(summary.locator(":scope > div")).toHaveCount(5);
  await expect(summary.locator(".agenda-day")).toHaveCount(0);
  await expect(summary.locator(".agenda-lunch")).toHaveCount(0);
});

test("busy date and compact month summary do not cause horizontal overflow",async({page})=>{
  await openSeptemberCalendar(page);
  await day(page,"2026-09-30").click();
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1);
  expect(overflow).toBeFalsy();
});

test("next-month summary exposes upcoming October school items",async({page})=>{
  await openSeptemberCalendar(page);
  const card=page.locator(".next-month-card");
  const disclosure=page.locator(".calendar-more");
  if(!(await disclosure.evaluate(el=>el.open)))await disclosure.locator("summary").click();
  await card.scrollIntoViewIfNeeded();
  await expect(card).toContainText("October");
  const text=await card.textContent();
  expect(text||"").toMatch(/Picture Day|Business Casual|HSA|Spelling/);
});


test("school-year date parsing crosses December into January in the actual app",async({browser})=>{
  const context=await browser.newContext({serviceWorkers:"block"});
  const page=await context.newPage();
  await page.clock.setFixedTime(new Date("2026-12-31T17:00:00Z"));
  await page.goto("http://127.0.0.1:4173/#calendar");
  await expect(page.locator(".calendar-card")).toBeVisible({timeout:10_000});
  await page.locator('[data-cal-day^="2026-12-31"]').click();
  await expect(page.locator(".calendar-day-heading h2")).toHaveText("December 31");
  await expect(page.locator(".calendar-day-card")).toContainText(/Christmas (?:Holiday|break)/i);
  await page.getByRole("button",{name:"Next month"}).click();
  await page.locator('[data-cal-day^="2027-01-01"]').click();
  await expect(page.locator(".calendar-day-heading h2")).toHaveText("January 1");
  await expect(page.locator(".calendar-day-card")).toContainText(/New Year|Christmas break/i);
  await expect(page.locator(".calendar-day-card")).toContainText(/no school|school closed/i);
  await context.close();
});

test("Calendar month and week link directly to the current official school calendar",async({page})=>{
  await page.clock.setFixedTime(new Date("2026-10-09T14:00:00Z"));
  await openCalendar(page);
  const month=page.locator(".calendar-screen .calendar-source-link a");
  await expect(month).toHaveCount(1);
  await expect(month).toContainText("Official ABVM calendar");
  await expect(month).toHaveAttribute("href","https://www.assumptionbvmschool.net/about/calendar");
  await expect(month).toHaveAttribute("target","_blank");
  await expect(month).toHaveAttribute("rel",/noopener noreferrer/);
  await page.locator('.calendar-segments [data-route="week"]').click();
  const week=page.locator(".week-screen .calendar-source-link a");
  await expect(week).toHaveCount(1);
  await expect(week).toHaveAttribute("href","https://www.assumptionbvmschool.net/about/calendar");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)).toBe(false);
});
