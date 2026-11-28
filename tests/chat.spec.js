import { expect, test } from '@playwright/test';
import fs from 'node:fs';

const shots = '/tmp/kids-chat-shots';
fs.mkdirSync(shots, { recursive: true });

async function sendMessage(page, text) {
  await page.waitForTimeout(500);
  await page.getByLabel('Message').fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
}

async function joinFromCurrent(page, { room, password, nickname }) {
  await page.getByLabel('Room name').fill(room);
  await page.getByLabel('Room password').fill(password);
  await page.getByLabel('Nickname').fill(nickname);
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: room })).toBeVisible();
}

test('two friends chat on a tablet-sized screen', async ({ browser }) => {
  const room = 'Sunny Room';
  const password = 'sunshine';
  const context1 = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const context2 = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const page1 = await context1.newPage();
  const page2 = await context2.newPage();

  await page1.goto('/');
  await page1.evaluate(() => document.fonts.ready);
  await expect(page1.getByRole('heading', { name: 'Kids Chat Room' })).toBeVisible();
  await expect(page1.getByText(/words today/i)).toHaveCount(0);
  await expect(page1.locator('input[type="file"]')).toHaveCount(0);
  await expect(page1.locator('iframe')).toHaveCount(0);
  const html = await page1.content();
  expect(html).not.toMatch(/google-analytics|googletagmanager|doubleclick/i);
  await page1.screenshot({ path: `${shots}/join_screen.png` });

  await joinFromCurrent(page1, { room, password, nickname: 'Maya' });
  await page2.goto('/');
  await joinFromCurrent(page2, { room, password, nickname: 'Leo' });

  await expect(page1.getByText('2 people here', { exact: true })).toBeVisible();
  await expect(page2.getByText('2 people here', { exact: true })).toBeVisible();
  await expect(page1.locator('#messages').getByText('Leo joined', { exact: true })).toBeVisible();
  await expect(page1.locator('.chip', { hasText: 'Maya' })).toBeVisible();
  await expect(page1.locator('.chip', { hasText: 'Leo' })).toBeVisible();
  await expect(page1.locator('.chip', { hasText: '(you)' })).toHaveCount(1);
  await expect(page2.locator('.chip', { hasText: '(you)' })).toHaveCount(1);

  const mayaTone = await page1.locator('.chip', { hasText: 'Maya' }).getAttribute('class');
  const leoTone = await page1.locator('.chip', { hasText: 'Leo' }).getAttribute('class');
  expect(mayaTone).toMatch(/tone-\d/);
  expect(leoTone).toMatch(/tone-\d/);
  expect(mayaTone).not.toEqual(leoTone);

  await sendMessage(page1, 'Hi Leo! Want to draw?');
  await expect(page2.getByText('Hi Leo! Want to draw?', { exact: true })).toBeVisible();

  await sendMessage(page2, 'Yes! I brought crayons 🎨');
  await expect(page1.getByText('Yes! I brought crayons 🎨', { exact: true })).toBeVisible();

  const mine = await page1.locator('.line.mine .bubble').first().boundingBox();
  const theirs = await page1.locator('.line.theirs .bubble').first().boundingBox();
  expect(mine.x).toBeGreaterThan(theirs.x);

  const lines = await page1.locator('#messages .line').count();
  expect(lines).toBeGreaterThanOrEqual(4);
  expect(await page1.locator('#messages .speak').count()).toBe(lines);

  await page2.getByLabel('Message').fill('a big yellow sun');
  await expect(page1.getByText(/Leo is typing/)).toBeVisible();
  await page1.screenshot({ path: `${shots}/chat_room.png` });

  await page1.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page1.getByRole('heading', { name: 'Read-aloud voice' })).toBeVisible();
  await page1.getByRole('button', { name: 'Done', exact: true }).click();

  await sendMessage(page1, 'What the hell');
  await expect(page2.locator('#messages')).toContainText('What the ★★★');
  await expect(page2.locator('#messages')).not.toContainText('hell');
  await expect(page1.locator('#messages')).not.toContainText('hell');

  await sendMessage(page1, 'hello classic assignment');
  await expect(page2.getByText('hello classic assignment', { exact: true })).toBeVisible();

  await sendMessage(page1, 'go to https://example.com/fun');
  await expect(page1.getByText(/words and emoji/i)).toBeVisible();
  await expect(page2.locator('#messages')).not.toContainText('example.com');

  await page1.setViewportSize({ width: 390, height: 844 });
  await expect(page1.getByText('hello classic assignment', { exact: true })).toBeInViewport();
  await expect(page1.getByRole('button', { name: 'Send', exact: true })).toBeInViewport();
  const phoneOverflow = await page1.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(phoneOverflow).toBeLessThanOrEqual(1);
  await page1.screenshot({ path: `${shots}/phone_chat.png` });

  await page1.setViewportSize({ width: 834, height: 1112 });
  const tabletOverflow = await page1.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(tabletOverflow).toBeLessThanOrEqual(1);

  await page1.getByRole('button', { name: 'Leave room', exact: true }).click();
  await page1.getByRole('button', { name: 'Yes, leave', exact: true }).click();
  await expect(page1.getByRole('heading', { name: 'Kids Chat Room' })).toBeVisible();
  await expect(page2.getByText('1 person here', { exact: true })).toBeVisible();
  await expect(page2.locator('#messages').getByText('Maya left', { exact: true })).toBeVisible();

  await context1.close();
  await context2.close();
});

test('wrong password and a taken nickname stay out', async ({ browser }) => {
  const context1 = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const context2 = await browser.newContext({ viewport: { width: 834, height: 1112 } });
  const page1 = await context1.newPage();
  const page2 = await context2.newPage();

  await page1.goto('/');
  await joinFromCurrent(page1, { room: 'Harbor', password: 'sunshine', nickname: 'Maya' });

  await page2.goto('/');
  await page2.getByLabel('Room name').fill('Harbor');
  await page2.getByLabel('Room password').fill('wrong');
  await page2.getByLabel('Nickname').fill('Sam');
  await page2.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(page2.locator('#join-alert')).toHaveText('Wrong password, try again');
  await expect(page2.locator('#chat-view')).toBeHidden();

  await page2.getByLabel('Room password').fill('sunshine');
  await page2.getByLabel('Nickname').fill('Maya');
  await page2.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(page2.locator('#join-alert')).toHaveText(
    'That nickname is already in this room. Try another!',
  );
  await expect(page2.locator('#chat-view')).toBeHidden();
  await expect(page1.getByText('1 person here', { exact: true })).toBeVisible();

  await context1.close();
  await context2.close();
});
