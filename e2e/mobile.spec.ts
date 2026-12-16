import { expect, test } from '@playwright/test';
import { openPlayer, startGame } from './helpers';

const PHONE = { width: 390, height: 844 };

test('lobby and table fit a phone screen', async ({ browser }) => {
  const host = await openPlayer(browser, 'Alice', '/', PHONE);
  const overflow = () => host.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await host.getByTestId('add-bot').click();
  await startGame(host);
  await expect(host.getByTestId('my-seat')).toBeInViewport();
  expect(await overflow()).toBeLessThanOrEqual(0);
});
