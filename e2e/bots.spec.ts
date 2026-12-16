import { expect, test } from '@playwright/test';
import { disableAutoDeal, openPlayer, playerNames, playHand, startGame } from './helpers';

test('local game: one human against two bots plays hands to the end', async ({ browser }) => {
  const host = await openPlayer(browser, 'Alice');
  await disableAutoDeal(host);
  await host.getByTestId('add-bot').click();
  await host.getByTestId('add-bot').click();
  await expect(host.getByTestId('player-row')).toHaveCount(3);
  // Bots announce their names over the mesh.
  await expect.poll(async () => (await playerNames(host)).filter((n) => !n.startsWith('Player ')).length).toBe(3);
  await startGame(host);
  await expect(host.getByTestId('my-hole')).toHaveText(/[0-9AKQJ].*[0-9AKQJ]/);
  const msg = await playHand([host]);
  expect(msg).toMatch(/wins|split/);
  await expect(host.getByTestId('leaderboard-row')).toHaveCount(3);

  // Next hand, this time folding.
  await host.getByTestId('deal-next').click();
  await expect(host.getByTestId('hand-number')).toHaveText('#2');
  expect(await playHand([host], ['fold'])).toMatch(/wins|split/);
  await expect(host.getByTestId('leaderboard')).toContainText('2 hands');
});

test('custom bot: rule bot with a chosen name and style', async ({ browser }) => {
  const host = await openPlayer(browser, 'Alice');
  await host.getByTestId('add-custom-bot').click();
  await host.getByTestId('bot-name').fill('Robo');
  await host.getByTestId('bot-provider').click();
  await host.getByRole('option', { name: /rule bot/ }).click();
  await host.getByTestId('add-bot-confirm').click();
  await expect.poll(() => playerNames(host)).toContain('Robo');
  await expect(host.getByTestId('player-list')).toContainText('Rule bot (balanced)');
});
