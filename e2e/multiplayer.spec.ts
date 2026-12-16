import { expect, test } from '@playwright/test';
import { disableAutoDeal, inviteUrl, openPlayer, playerNames, playHand, startGame } from './helpers';

test('two humans: join by link, names and chat propagate, play a hand to showdown', async ({ browser }) => {
  const host = await openPlayer(browser, 'Alice');
  await disableAutoDeal(host);
  const guest = await openPlayer(browser, 'Bob', await inviteUrl(host));
  await expect.poll(() => playerNames(host)).toEqual(expect.arrayContaining(['Alice', 'Bob']));
  await expect.poll(() => playerNames(guest)).toEqual(expect.arrayContaining(['Alice', 'Bob']));
  await expect(guest.getByTestId('waiting-for-host')).toBeVisible();

  await guest.getByTestId('chat-input').fill('hi Alice');
  await guest.getByTestId('chat-send').click();
  await expect(host.getByTestId('chat-message')).toContainText(['Bob: hi Alice']);

  await startGame(host);
  await expect(guest.getByTestId('table-page')).toBeVisible();
  await expect(host.getByTestId('my-hole')).toHaveText(/[0-9AKQJ].*[0-9AKQJ]/);
  await expect(guest.getByTestId('my-hole')).toHaveText(/[0-9AKQJ].*[0-9AKQJ]/);
  const msg = await playHand([host, guest]);
  expect(msg).toMatch(/wins|split/);
  // At showdown both players see the same board.
  await expect(guest.getByTestId('board')).toHaveText(await host.getByTestId('board').textContent() ?? '');
});

test('two humans: a fold preflop ends the hand', async ({ browser }) => {
  const host = await openPlayer(browser, 'Alice');
  await disableAutoDeal(host);
  const guest = await openPlayer(browser, 'Bob', await inviteUrl(host));
  await expect.poll(() => playerNames(host)).toHaveLength(2);
  await startGame(host);
  const msg = await playHand([host, guest], ['fold', 'fold']);
  expect(msg).toContain('everyone else folded');
});

test('mixed game: host, a bot and a remote human', async ({ browser }) => {
  const host = await openPlayer(browser, 'Alice');
  await disableAutoDeal(host);
  await host.getByTestId('add-bot').click();
  const guest = await openPlayer(browser, 'Bob', await inviteUrl(host));
  await expect.poll(() => playerNames(host)).toHaveLength(3);
  // The guest learns the bot's name through the mesh too.
  await expect.poll(async () => (await playerNames(guest)).length).toBe(3);
  await startGame(host);
  await expect(guest.getByTestId('table-page')).toBeVisible();
  expect(await playHand([host, guest])).toMatch(/wins|split/);
});
