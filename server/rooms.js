import crypto from 'node:crypto';
import { containsLink, filterProfanity, hasProfanity, sanitize } from './filter.js';

const THIRTY_MINUTES = 30 * 60 * 1000;
const NAME_RE = /^[\p{L}\p{N}]+(?:[ '\-][\p{L}\p{N}]+)*$/u;

export const LIMITS = {
  maxMessages: 200,
  maxMessageLength: 200,
  maxRooms: 500,
  roomName: [2, 24],
  nickname: [2, 16],
  password: 40,
  sendsPerWindow: 10,
  sendWindowMs: 10_000,
  minSendGapMs: 400,
  typingMs: 4000,
};

export function colorIndexFor(nickname) {
  let hash = 2166136261;
  for (const ch of String(nickname).toLowerCase()) {
    hash ^= ch.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 10;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32);
  return { salt: salt.toString('hex'), passwordHash: hash.toString('hex') };
}

function passwordMatches(password, room) {
  try {
    const salt = Buffer.from(room.salt, 'hex');
    const expected = Buffer.from(room.passwordHash, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function cleanName(value, min, max, kind) {
  const lengthMessage =
    kind === 'room'
      ? 'Pick a room name (2 to 24 characters).'
      : 'Pick a nickname (2 to 16 characters).';
  const lettersMessage =
    kind === 'room'
      ? 'Use letters and numbers for the room name.'
      : 'Use letters and numbers in your nickname.';
  if (typeof value !== 'string') return { ok: false, message: lengthMessage };
  let name = value.slice(0, 80).normalize('NFKC');
  name = name.replace(/[\u0000-\u001F\u007F]/g, '');
  name = name.replace(/[\u200B-\u200D\uFEFF]/g, '');
  name = name.replace(/[\u2018\u2019\u02BC]/g, "'");
  name = name.replace(/[\u2013\u2014]/g, '-');
  name = name.trim().replace(/\s+/g, ' ');
  const length = [...name].length;
  if (length < min || length > max) return { ok: false, message: lengthMessage };
  if (!NAME_RE.test(name)) return { ok: false, message: lettersMessage };
  return { ok: true, value: name };
}

function cleanPassword(password) {
  if (typeof password !== 'string') {
    return { ok: false, message: 'Pick a secret word so only friends can join.' };
  }
  let value = password.slice(0, 200).normalize('NFKC');
  value = value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!value) return { ok: false, message: 'Pick a secret word so only friends can join.' };
  if (value.length > LIMITS.password) {
    return { ok: false, message: 'That secret word is too long.' };
  }
  return { ok: true, value };
}

function publicMember(member) {
  return {
    id: member.id,
    nickname: member.nickname,
    colorIndex: member.colorIndex,
  };
}

export function createRoomStore({
  ttlMs = THIRTY_MINUTES,
  maxMessages = LIMITS.maxMessages,
  maxRooms = LIMITS.maxRooms,
  now = () => Date.now(),
} = {}) {
  const rooms = new Map();
  const byMember = new Map();

  function pushMessage(room, message) {
    room.messages.push(message);
    if (room.messages.length > maxMessages) {
      room.messages.splice(0, room.messages.length - maxMessages);
    }
    return message;
  }

  function find(memberId) {
    const roomKey = byMember.get(memberId);
    if (!roomKey) return null;
    const room = rooms.get(roomKey);
    const member = room?.members.get(memberId);
    if (!room || !member) return null;
    return { room, member, roomKey };
  }

  function join({ roomName, password, nickname }) {
    const roomClean = cleanName(roomName, LIMITS.roomName[0], LIMITS.roomName[1], 'room');
    if (!roomClean.ok) return { ok: false, code: 'bad_room', message: roomClean.message };
    const nickClean = cleanName(nickname, LIMITS.nickname[0], LIMITS.nickname[1], 'nickname');
    if (!nickClean.ok) return { ok: false, code: 'bad_nickname', message: nickClean.message };
    const passClean = cleanPassword(password);
    if (!passClean.ok) return { ok: false, code: 'bad_password', message: passClean.message };

    if (hasProfanity(roomClean.value)) {
      return { ok: false, code: 'bad_room', message: 'Please pick a kinder room name.' };
    }
    if (hasProfanity(nickClean.value)) {
      return { ok: false, code: 'bad_nickname', message: 'Please pick a kinder nickname.' };
    }

    const key = roomClean.value.toLowerCase();
    let room = rooms.get(key);
    if (!room) {
      if (rooms.size >= maxRooms) {
        return {
          ok: false,
          code: 'full',
          message: 'Too many rooms right now. Try again in a little while.',
        };
      }
      let hashed;
      try {
        hashed = hashPassword(passClean.value);
      } catch {
        return { ok: false, code: 'invalid', message: 'Try a different secret word.' };
      }
      room = {
        key,
        name: roomClean.value,
        salt: hashed.salt,
        passwordHash: hashed.passwordHash,
        members: new Map(),
        messages: [],
        emptySince: null,
      };
      rooms.set(key, room);
    } else if (!passwordMatches(passClean.value, room)) {
      return { ok: false, code: 'bad_password', message: 'Wrong password, try again' };
    }

    const taken = [...room.members.values()].some(
      (member) => member.nickname.toLowerCase() === nickClean.value.toLowerCase(),
    );
    if (taken) {
      return {
        ok: false,
        code: 'nickname_taken',
        message: 'That nickname is already in this room. Try another!',
      };
    }

    const member = {
      id: crypto.randomUUID(),
      nickname: nickClean.value,
      colorIndex: colorIndexFor(nickClean.value),
      typingUntil: 0,
      sends: [],
    };
    room.members.set(member.id, member);
    byMember.set(member.id, key);
    room.emptySince = null;
    const systemMessage = pushMessage(room, {
      id: crypto.randomUUID(),
      kind: 'system',
      text: `${member.nickname} joined`,
      at: now(),
    });

    return {
      ok: true,
      memberId: member.id,
      roomKey: key,
      roomName: room.name,
      you: publicMember(member),
      members: [...room.members.values()].map(publicMember),
      messages: room.messages.map((message) => ({ ...message })),
      systemMessage,
    };
  }

  function postMessage(memberId, raw) {
    const found = find(memberId);
    if (!found) return { ok: false, code: 'not_in_room', message: 'Join a room first.' };
    const { room, member, roomKey } = found;
    if (typeof raw !== 'string') {
      return { ok: false, code: 'empty', message: 'Type a message first.' };
    }
    if (raw.length > 400) {
      return {
        ok: false,
        code: 'too_long',
        message: 'That message is a bit long. Keep it under 200 characters.',
      };
    }

    let text;
    try {
      text = sanitize(raw).trim().replace(/[ \t]{2,}/g, ' ');
    } catch {
      return { ok: false, code: 'empty', message: 'Type a message first.' };
    }
    if (!text) return { ok: false, code: 'empty', message: 'Type a message first.' };
    if (text.length > LIMITS.maxMessageLength) {
      return {
        ok: false,
        code: 'too_long',
        message: 'That message is a bit long. Keep it under 200 characters.',
      };
    }

    const nowTs = now();
    member.sends = member.sends.filter((stamp) => nowTs - stamp < LIMITS.sendWindowMs);
    const last = member.sends.at(-1) ?? 0;
    if (member.sends.length >= LIMITS.sendsPerWindow || (last && nowTs - last < LIMITS.minSendGapMs)) {
      return { ok: false, code: 'rate_limit', message: 'Slow down a little!' };
    }

    if (containsLink(text)) {
      member.sends.push(nowTs);
      return {
        ok: false,
        code: 'link',
        message: 'This room is for words and emoji. Try your message without the link.',
      };
    }

    text = filterProfanity(text).trim();
    if (!text) return { ok: false, code: 'empty', message: 'Type a message first.' };

    member.sends.push(nowTs);
    const typingCleared = member.typingUntil > nowTs;
    member.typingUntil = 0;
    const message = pushMessage(room, {
      id: crypto.randomUUID(),
      kind: 'chat',
      text,
      nickname: member.nickname,
      colorIndex: member.colorIndex,
      at: nowTs,
    });
    return { ok: true, roomKey, message: { ...message }, typingCleared };
  }

  function setTyping(memberId, isTyping) {
    const found = find(memberId);
    if (!found) return { ok: false };
    const { member, roomKey } = found;
    const nowTs = now();
    const was = member.typingUntil > nowTs;
    member.typingUntil = isTyping ? nowTs + LIMITS.typingMs : 0;
    const active = member.typingUntil > nowTs;
    return { ok: true, roomKey, changed: was !== active };
  }

  function leave(memberId) {
    const found = find(memberId);
    if (!found) return null;
    const { room, member, roomKey } = found;
    room.members.delete(memberId);
    byMember.delete(memberId);
    const systemMessage = pushMessage(room, {
      id: crypto.randomUUID(),
      kind: 'system',
      text: `${member.nickname} left`,
      at: now(),
    });
    if (room.members.size === 0) room.emptySince = now();
    return {
      roomKey,
      members: [...room.members.values()].map(publicMember),
      systemMessage,
    };
  }

  function typingNames(roomKey, exceptId) {
    const room = rooms.get(roomKey);
    if (!room) return [];
    const nowTs = now();
    const names = [];
    for (const member of room.members.values()) {
      if (member.id === exceptId) continue;
      if (member.typingUntil > nowTs) names.push(member.nickname);
    }
    return names;
  }

  function expireTyping() {
    const nowTs = now();
    const changed = [];
    for (const [key, room] of rooms) {
      let flipped = false;
      for (const member of room.members.values()) {
        if (member.typingUntil && member.typingUntil <= nowTs) {
          member.typingUntil = 0;
          flipped = true;
        }
      }
      if (flipped) changed.push(key);
    }
    return changed;
  }

  function sweepEmpty() {
    const nowTs = now();
    for (const [key, room] of rooms) {
      if (room.members.size > 0) continue;
      if (!room.emptySince) room.emptySince = nowTs;
      if (nowTs - room.emptySince >= ttlMs) rooms.delete(key);
    }
  }

  function getRoom(name) {
    if (typeof name !== 'string') return null;
    return rooms.get(name.trim().toLowerCase()) ?? null;
  }

  return {
    join,
    postMessage,
    setTyping,
    leave,
    typingNames,
    expireTyping,
    sweepEmpty,
    getRoom,
  };
}
