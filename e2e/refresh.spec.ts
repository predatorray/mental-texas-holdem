import { expect, test } from '@playwright/test';
import { disableAutoDeal, inviteUrl, openPlayer, playerNames, playHand, startGame } from './helpers';

test('a guest refreshing mid-hand recovers its cards and the hand finishes', async ({ browser }) => {
  const host = await openPlayer(browser, 'Alice');
  await disableAutoDeal(host);
  const guest = await openPlayer(browser, 'Bob', await inviteUrl(host));
  await expect.poll(() => playerNames(host)).toHaveLength(2);
  await startGame(host);
  // Face-down placeholders have no text; wait for the decrypted cards.
  await expect(guest.getByTestId('my-hole')).toHaveText(/[0-9AKQJ].*[0-9AKQJ]/);
  const before = await guest.getByTestId('my-hole').textContent();

  await guest.reload();
  await expect(guest.getByTestId('table-page')).toBeVisible({ timeout: 60_000 });
  await expect(guest.getByTestId('my-hole')).toHaveText(before ?? '', { timeout: 60_000 });
  expect(await playHand([host, guest])).toMatch(/wins|split/);
});
