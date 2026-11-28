import assert from 'node:assert/strict';
import test from 'node:test';
import WebSocket from 'ws';
import { STAR } from '../server/filter.js';
import { start } from '../server/index.js';

function openClient(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const pending = [];
  const waiters = [];
  ws.on('message', (data) => {
    const message = JSON.parse(data.toString());
    const waiter = waiters.shift();
    if (waiter) waiter(message);
    else pending.push(message);
  });
  const ready = new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  return {
    ready,
    send(payload) {
      ws.send(JSON.stringify(payload));
    },
    next(timeout = 3000) {
      if (pending.length) return Promise.resolve(pending.shift());
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timed out waiting for a message')), timeout);
        waiters.push((message) => {
          clearTimeout(timer);
          resolve(message);
        });
      });
    },
    close() {
      ws.close();
    },
  };
}

async function join(client, { room, password, nickname }) {
  client.send({ type: 'join', room, password, nickname });
  const message = await client.next();
  return message;
}

test('two sockets chat, and a wrong password is refused', async (t) => {
  const server = await start({ port: 0, host: '127.0.0.1' });
  t.after(() => server.close());

  const health = await fetch(`http://127.0.0.1:${server.port}/health`);
  assert.equal(health.status, 200);
  const page = await fetch(`http://127.0.0.1:${server.port}/`);
  const html = await page.text();
  assert.match(html, /Kids Chat Room/);
  assert.doesNotMatch(html, /src="https?:/);
  assert.doesNotMatch(html, /google-analytics|googletagmanager/i);

  const blocked = await fetch(`http://127.0.0.1:${server.port}/message`, { method: 'POST', body: 'hi' });
  assert.equal(blocked.status, 405);

  const maya = openClient(server.port);
  const leo = openClient(server.port);
  await Promise.all([maya.ready, leo.ready]);

  const mayaJoin = await join(maya, { room: 'Play Room', password: 'correct-horse', nickname: 'Maya' });
  assert.equal(mayaJoin.type, 'joined');
  assert.equal(mayaJoin.room, 'Play Room');
  assert.equal(mayaJoin.members.length, 1);
  assert.equal(JSON.stringify(mayaJoin).includes('correct-horse'), false);
  assert.equal(mayaJoin.messages.at(-1).text, 'Maya joined');

  const leoJoin = await join(leo, { room: 'play room', password: 'correct-horse', nickname: 'Leo' });
  assert.equal(leoJoin.type, 'joined');
  assert.equal(leoJoin.members.length, 2);
  assert.equal(leoJoin.you.nickname, 'Leo');

  const presence = await maya.next();
  assert.equal(presence.type, 'presence');
  assert.equal(presence.members.length, 2);
  assert.equal(presence.message.text, 'Leo joined');

  leo.send({ type: 'message', text: 'Hi Maya' });
  const echo = await leo.next();
  const relay = await maya.next();
  assert.equal(echo.type, 'chat');
  assert.equal(relay.type, 'chat');
  assert.equal(relay.message.text, 'Hi Maya');
  assert.equal(relay.message.nickname, 'Leo');

  maya.send({ type: 'message', text: 'What the hell' });
  const toLeo = await leo.next();
  const toMaya = await maya.next();
  assert.equal(toLeo.message.text, `What the ${STAR}`);
  assert.equal(toMaya.message.text, `What the ${STAR}`);
  assert.equal(toLeo.message.text.includes('hell'), false);

  await new Promise((resolve) => setTimeout(resolve, 450));
  leo.send({ type: 'message', text: 'https://example.com/secret' });
  const rejected = await leo.next();
  assert.equal(rejected.type, 'error');
  assert.match(rejected.message, /words and emoji/);
  await assert.rejects(() => maya.next(400), /timed out/);

  const sam = openClient(server.port);
  await sam.ready;
  const wrong = await join(sam, { room: 'Play Room', password: 'nope', nickname: 'Sam' });
  assert.equal(wrong.type, 'error');
  assert.equal(wrong.message, 'Wrong password, try again');

  maya.close();
  leo.close();
  sam.close();
});
