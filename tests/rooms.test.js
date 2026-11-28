import assert from 'node:assert/strict';
import test from 'node:test';
import { STAR } from '../server/filter.js';
import { colorIndexFor, createRoomStore } from '../server/rooms.js';

test('nicknames get stable distinct colors', () => {
  assert.equal(colorIndexFor('Maya'), colorIndexFor('Maya'));
  assert.notEqual(colorIndexFor('Maya'), colorIndexFor('Leo'));
});

test('first friend sets the password and a wrong one is rejected', () => {
  const store = createRoomStore();
  const created = store.join({ roomName: 'Sunny Room', password: 'sunshine-pony', nickname: 'Maya' });
  assert.equal(created.ok, true);
  assert.equal(created.roomName, 'Sunny Room');
  assert.equal(created.messages.at(-1).text, 'Maya joined');

  const room = store.getRoom('sunny room');
  const snapshot = JSON.stringify(room);
  assert.equal(snapshot.includes('sunshine-pony'), false);
  assert.notEqual(room.passwordHash, 'sunshine-pony');
  assert.equal(room.passwordHash.length, 64);
  assert.equal(room.salt.length, 32);

  const other = createRoomStore();
  other.join({ roomName: 'Sunny Room', password: 'sunshine-pony', nickname: 'Maya' });
  assert.notEqual(other.getRoom('sunny room').passwordHash, room.passwordHash);

  const wrong = store.join({ roomName: 'sunny room', password: 'nope', nickname: 'Leo' });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.message, 'Wrong password, try again');
  assert.equal(store.getRoom('sunny room').members.size, 1);
});

test('nicknames are unique, capped, and filtered', () => {
  const store = createRoomStore();
  store.join({ roomName: 'Art', password: 'cats', nickname: 'Maya' });
  const taken = store.join({ roomName: 'Art', password: 'cats', nickname: 'maya' });
  assert.equal(taken.ok, false);
  assert.equal(taken.message, 'That nickname is already in this room. Try another!');

  const rude = store.join({ roomName: 'Art', password: 'cats', nickname: 'hell' });
  assert.equal(rude.ok, false);
  assert.equal(rude.message, 'Please pick a kinder nickname.');

  const ashley = store.join({ roomName: 'Art', password: 'cats', nickname: 'Ashley' });
  assert.equal(ashley.ok, true);

  const short = store.join({ roomName: 'Art', password: 'cats', nickname: 'A' });
  assert.equal(short.message, 'Pick a nickname (2 to 16 characters).');
});

test('bad words are starred and links are rejected', () => {
  const store = createRoomStore();
  const joined = store.join({ roomName: 'Art', password: 'cats', nickname: 'Maya' });
  let time = 10_000;
  const timed = createRoomStore({ now: () => time });
  const maya = timed.join({ roomName: 'Art', password: 'cats', nickname: 'Maya' });

  const starred = timed.postMessage(maya.memberId, 'What the hell');
  assert.equal(starred.ok, true);
  assert.equal(starred.message.text, `What the ${STAR}`);

  time += 1000;
  const safe = timed.postMessage(maya.memberId, 'hello classic assignment');
  assert.equal(safe.message.text, 'hello classic assignment');

  time += 1000;
  const link = timed.postMessage(maya.memberId, 'go to https://example.com/hi');
  assert.equal(link.ok, false);
  assert.equal(link.message, 'This room is for words and emoji. Try your message without the link.');
  assert.equal(timed.getRoom('art').messages.some((item) => item.text.includes('example.com')), false);

  time += 1000;
  const tagged = timed.postMessage(maya.memberId, 'see <a href="https://evil.com">this</a>');
  assert.equal(tagged.ok, true);
  assert.equal(tagged.message.text, 'see this');

  assert.equal(joined.ok, true);
});

test('rate limit and 200 message cap', () => {
  let time = 5_000;
  const store = createRoomStore({ now: () => time });
  const maya = store.join({ roomName: 'Art', password: 'cats', nickname: 'Maya' });

  const first = store.postMessage(maya.memberId, 'one');
  assert.equal(first.ok, true);
  const burst = store.postMessage(maya.memberId, 'two');
  assert.equal(burst.ok, false);
  assert.equal(burst.message, 'Slow down a little!');

  for (let i = 0; i < 205; i += 1) {
    time += 1000;
    const result = store.postMessage(maya.memberId, `m${i}`);
    assert.equal(result.ok, true, `m${i}`);
  }
  const room = store.getRoom('art');
  assert.equal(room.messages.length, 200);
  assert.equal(room.messages[0].text, 'm5');
  assert.equal(room.messages.at(-1).text, 'm204');
  assert.equal(room.messages.some((item) => item.text === 'm0'), false);
});

test('empty rooms disappear after about 30 minutes', () => {
  let time = 1_000_000;
  const store = createRoomStore({ now: () => time });
  const maya = store.join({ roomName: 'Fort', password: 'cats', nickname: 'Maya' });
  store.postMessage(maya.memberId, 'brb');
  store.leave(maya.memberId);
  assert.equal(store.getRoom('fort').messages.at(-1).text, 'Maya left');

  time += 29 * 60 * 1000;
  store.sweepEmpty();
  assert.ok(store.getRoom('fort'));

  const back = store.join({ roomName: 'Fort', password: 'cats', nickname: 'Leo' });
  assert.equal(back.ok, true);
  assert.equal(back.messages.some((item) => item.text === 'Maya left'), true);
  store.leave(back.memberId);

  time += 31 * 60 * 1000;
  store.sweepEmpty();
  assert.equal(store.getRoom('fort'), null);
});

test('typing names show up and expire', () => {
  let time = 50_000;
  const store = createRoomStore({ now: () => time });
  const maya = store.join({ roomName: 'Art', password: 'cats', nickname: 'Maya' });
  const leo = store.join({ roomName: 'Art', password: 'cats', nickname: 'Leo' });
  const started = store.setTyping(leo.memberId, true);
  assert.equal(started.changed, true);
  assert.deepEqual(store.typingNames(maya.roomKey, maya.you.id), ['Leo']);
  assert.deepEqual(store.typingNames(maya.roomKey, leo.you.id), []);
  time += 5000;
  assert.deepEqual(store.expireTyping(), [maya.roomKey]);
  assert.deepEqual(store.typingNames(maya.roomKey, maya.you.id), []);
});
