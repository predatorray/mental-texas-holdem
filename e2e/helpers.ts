import { expect, type Browser, type Page } from '@playwright/test';

export async function openPlayer(browser: Browser, name: string, url = '/', viewport = { width: 1440, height: 900 }): Promise<Page> {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log(`[${name}] pageerror:`, e.message));
  await page.goto(url);
  await setName(page, name);
  return page;
}

export async function setName(page: Page, name: string) {
  await page.getByTestId('name-input').fill(name);
  await page.getByTestId('name-save').click();
}

export async function inviteUrl(page: Page): Promise<string> {
  await expect(page.getByTestId('remote-status')).toHaveText('Online');
  return page.getByTestId('invite-link').inputValue();
}

export async function playerNames(page: Page): Promise<string[]> {
  return page.getByTestId('player-name').allTextContents();
}

/** Host starts the first hand; resolves once the table is shown. */
export async function startGame(host: Page) {
  await expect(host.getByTestId('start-game')).toBeEnabled();
  await host.getByTestId('start-game').click();
  await expect(host.getByTestId('table-page')).toBeVisible();
}

type Policy = 'passive' | 'fold';

/**
 * Plays for every given human until the current hand ends: on its turn each one checks/calls
 * ("passive") or folds ("fold"). Returns the final centre message.
 */
export async function playHand(pages: Page[], policies: Policy[] = pages.map(() => 'passive'), timeoutMs = 90_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      const msg = p.getByTestId('centre-message');
      if ((await msg.count()) && /wins|split/.test((await msg.textContent()) ?? '')) return (await msg.textContent())!;
      if (await p.getByTestId('action-bar').isVisible().catch(() => false)) {
        const btn =
          policies[i] === 'fold'
            ? p.getByTestId('action-fold')
            : (await p.getByTestId('action-check').count())
              ? p.getByTestId('action-check')
              : p.getByTestId('action-call');
        if (await btn.isEnabled().catch(() => false)) await btn.click().catch(() => undefined);
      }
    }
    await pages[0].waitForTimeout(150);
  }
  throw new Error('hand did not finish in time');
}

/** Turn auto-deal off (host lobby) so tests control when hands start. */
export async function disableAutoDeal(host: Page) {
  const sw = host.getByLabel('Auto-deal next hand');
  if (await sw.isChecked()) await sw.click();
}
