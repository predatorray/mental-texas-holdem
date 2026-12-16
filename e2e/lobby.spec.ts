import { expect, test } from '@playwright/test';
import { openPlayer, playerNames } from './helpers';

test('lobby shows the invite link, the host alone, and start is disabled', async ({ browser }) => {
  const host = await openPlayer(browser, 'Alice');
  await expect(host.getByTestId('lobby')).toBeVisible();
  await expect(host.getByTestId('invite-link')).toHaveValue(/\?gameRoomId=\w+/);
  await expect.poll(() => playerNames(host)).toEqual(['Alice']);
  await expect(host.getByTestId('start-game')).toBeDisabled();
});

test('chat works in the lobby', async ({ browser }) => {
  const host = await openPlayer(browser, 'Alice');
  await host.getByTestId('chat-input').fill('hello table');
  await host.getByTestId('chat-send').click();
  await expect(host.getByTestId('chat-message')).toContainText(['You: hello table']);
});

test('adding a bot enables start; the bot can be removed again', async ({ browser }) => {
  const host = await openPlayer(browser, 'Alice');
  await host.getByTestId('add-bot').click();
  await expect(host.getByTestId('player-row')).toHaveCount(2);
  await expect(host.getByTestId('start-game')).toBeEnabled();
  await host.getByRole('button', { name: 'Remove bot' }).click();
  await expect(host.getByTestId('player-row')).toHaveCount(1);
  await expect(host.getByTestId('start-game')).toBeDisabled();
});
