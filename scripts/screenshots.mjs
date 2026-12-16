// Takes README/PR screenshots of a running dev server (see PLAN.md for how to start one):
//   node scripts/screenshots.mjs [outDir] [baseUrl]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'docs/screenshots';
const base = process.argv[3] ?? 'http://127.0.0.1:5173/';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const desktop = { viewport: { width: 1440, height: 810 }, deviceScaleFactor: 2 };

async function player(name, url = base, opts = desktop) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  await page.goto(url);
  await page.getByTestId('name-input').fill(name);
  await page.getByTestId('name-save').click();
  return page;
}
const visible = (l) => l.isVisible().catch(() => false);
const text = async (l) => (await l.textContent({ timeout: 300 }).catch(() => '')) ?? '';
/** Passive play for the humans until `until()` is true. */
async function play(pages, until, ms = 120000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await until()) return true;
    for (const p of pages) {
      if (await visible(p.getByTestId('action-bar'))) {
        const b = (await p.getByTestId('action-check').count()) ? p.getByTestId('action-check') : p.getByTestId('action-call');
        if (await b.isEnabled().catch(() => false)) await b.click().catch(() => {});
      }
    }
    await pages[0].waitForTimeout(150);
  }
  return false;
}
const result = (p) => async () => /wins|split/.test(await text(p.getByTestId('centre-message')));

// 1) Local game: you vs three bots.
const host = await player('Alice');
await host.getByLabel('Auto-deal next hand').click();
for (let i = 0; i < 3; i++) await host.getByTestId('add-bot').click();
await host.waitForFunction(() => [...document.querySelectorAll('[data-testid=player-name]')].filter((e) => !e.textContent.startsWith('Player ')).length === 4);
await host.screenshot({ path: `${out}/lobby.png` });
await host.getByTestId('add-custom-bot').click();
await host.getByTestId('bot-provider').click();
await host.getByRole('option', { name: /Anthropic/ }).click();
await host.waitForTimeout(300);
await host.screenshot({ path: `${out}/add-bot.png` });
await host.keyboard.press('Escape');
await host.getByRole('button', { name: 'Cancel' }).click().catch(() => {});
await host.getByTestId('start-game').click();
await host.getByTestId('table-page').waitFor();
// Play until there is a flop and it is our turn, for the in-hand shot.
let shot = false;
for (let hand = 0; hand < 6 && !shot; hand++) {
  await play([host], async () => {
    const flop = (await text(host.getByTestId('board'))).length > 4;
    if (flop && (await visible(host.getByTestId('action-bar')))) {
      await host.waitForTimeout(600);
      await host.screenshot({ path: `${out}/table.png` });
      shot = true;
      return true;
    }
    return result(host)();
  });
  if (!shot) {
    await play([host], result(host));
    await host.getByTestId('deal-next').click();
    await host.waitForTimeout(500);
  }
}
await play([host], async () => {
  const r = await result(host)();
  return r && (await text(host.getByTestId('centre-message'))).includes('(');
}, 180000).then(async (ok) => {
  if (!ok) return;
  await host.waitForTimeout(800);
  await host.screenshot({ path: `${out}/showdown.png` });
});

// 2) Mixed game: two humans over WebRTC + one bot; the guest's view.
const h2 = await player('Alice');
await h2.getByLabel('Auto-deal next hand').click();
await h2.getByTestId('add-bot').click();
await h2.getByTestId('remote-status').filter({ hasText: 'Online' }).waitFor();
const invite = await h2.getByTestId('invite-link').inputValue();
const guest = await player('Bob', invite);
await h2.waitForFunction(() => document.querySelectorAll('[data-testid=player-row]').length === 3);
await guest.getByTestId('chat-input').fill('gl hf!');
await guest.getByTestId('chat-send').click();
await guest.waitForTimeout(1500);
await guest.screenshot({ path: `${out}/guest-lobby.png` });
await h2.getByTestId('start-game').click();
await guest.getByTestId('table-page').waitFor();
await play([h2, guest], async () => (await visible(guest.getByTestId('action-bar'))) && (await text(guest.getByTestId('my-hole'))).length > 2);
await guest.waitForTimeout(600);
await guest.screenshot({ path: `${out}/mixed-guest.png` });

// 3) Phone.
const phone = await player('Alice', base, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
await phone.getByTestId('add-bot').click();
await phone.getByTestId('add-bot').click();
await phone.waitForFunction(() => document.querySelectorAll('[data-testid=player-row]').length === 3);
await phone.getByTestId('start-game').click();
await play([phone], async () => (await visible(phone.getByTestId('action-bar'))) && (await text(phone.getByTestId('my-hole'))).length > 2);
await phone.waitForTimeout(600);
await phone.screenshot({ path: `${out}/phone.png` });

await browser.close();
console.log('screenshots written to', out);
