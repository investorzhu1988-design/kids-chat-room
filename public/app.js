const STORAGE_ROOM = 'kids-chat-room-room';
const STORAGE_NICK = 'kids-chat-room-nickname';
const STORAGE_VOICE = 'kids-chat-room-voice';

const EMOJI_GROUPS = [
  ['Faces', ['😀', '😄', '😁', '😊', '😍', '🤗', '😎', '🤩', '😜', '😇', '😴', '🥳']],
  ['Hands', ['👍', '👏', '🙌', '👋', '✌️', '🤝', '💪']],
  ['Hearts', ['❤️', '💛', '💚', '💙', '💜', '💖', '⭐', '🌟', '✨', '🌈']],
  ['Animals', ['🐶', '🐱', '🐰', '🦊', '🐻', '🐼', '🐸', '🐵', '🦄', '🐝', '🦋', '🐧']],
  ['Food', ['🍎', '🍓', '🍉', '🍕', '🍪', '🍦', '🧁', '🎂']],
  ['Play', ['⚽', '🏀', '🎮', '🎈', '🎉', '🎁', '🚀', '☀️', '🌸', '🎵', '📚', '✏️']],
];

const $ = (id) => document.getElementById(id);

const joinView = $('join-view');
const chatView = $('chat-view');
const joinForm = $('join-form');
const joinButton = $('join-btn');
const joinAlert = $('join-alert');
const roomInput = $('room-name');
const passwordInput = $('room-password');
const nickInput = $('nickname');
const togglePassword = $('toggle-password');
const roomTitle = $('room-title');
const peopleCount = $('people-count');
const chips = $('chips');
const messagesEl = $('messages');
const typingEl = $('typing');
const chatError = $('chat-error');
const composer = $('composer');
const messageInput = $('message-input');
const sendButton = $('send-btn');
const emojiButton = $('emoji-btn');
const emojiPanel = $('emoji-panel');
const emojiBody = $('emoji-body');
const emojiClose = $('emoji-close');
const settingsButton = $('settings-btn');
const settingsDialog = $('settings-dialog');
const voiceSelect = $('voice-select');
const voiceNote = $('voice-note');
const voiceSample = $('voice-sample');
const settingsDone = $('settings-done');
const leaveButton = $('leave-btn');
const leaveDialog = $('leave-dialog');
const stayButton = $('stay-btn');
const confirmLeave = $('confirm-leave');
const live = $('live');
const speakTemplate = $('speak-icon');

const state = {
  socket: null,
  you: null,
  room: '',
  inRoom: false,
  leaving: false,
  sawJoinError: false,
  lastSent: '',
  seen: new Set(),
  failTimer: 0,
};

let chatErrorTimer = 0;
let typingTimer = 0;
let lastTypingPulse = 0;
let speakTimer = 0;

function storageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode or blocked storage */
  }
}

function friendly(message) {
  if (typeof message !== 'string') return 'Something went wrong. Try again.';
  const clean = message.replace(/[\u0000-\u001F]/g, '').slice(0, 200);
  return clean || 'Something went wrong. Try again.';
}

function toneClass(index) {
  const n = Number(index);
  if (!Number.isInteger(n) || n < 0 || n > 9) return 'tone-0';
  return `tone-${n}`;
}

function showJoinAlert(message, kind = 'error') {
  joinAlert.hidden = false;
  joinAlert.textContent = message;
  joinAlert.classList.toggle('is-notice', kind === 'notice');
}

function hideJoinAlert() {
  joinAlert.hidden = true;
  joinAlert.textContent = '';
  joinAlert.classList.remove('is-notice');
}

function setJoining(on) {
  joinButton.disabled = on;
  joinButton.textContent = on ? 'Joining…' : 'Join';
  joinButton.setAttribute('aria-busy', on ? 'true' : 'false');
}

function showChatError(message) {
  const nearBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 180;
  chatError.hidden = false;
  chatError.textContent = message;
  window.clearTimeout(chatErrorTimer);
  chatErrorTimer = window.setTimeout(() => {
    chatError.hidden = true;
  }, 4500);
  if (nearBottom) requestAnimationFrame(() => requestAnimationFrame(stickToBottom));
}

function stopSpeech() {
  window.clearTimeout(speakTimer);
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* ignore */
  }
  document.querySelectorAll('.speak.is-speaking').forEach((el) => el.classList.remove('is-speaking'));
}

function closeEmoji() {
  emojiPanel.hidden = true;
  emojiButton.setAttribute('aria-expanded', 'false');
}

function showJoin(message = '', kind = 'error') {
  state.inRoom = false;
  chatView.hidden = true;
  joinView.hidden = false;
  document.body.classList.remove('is-chatting');
  document.title = 'Kids Chat Room';
  closeEmoji();
  stopSpeech();
  if (message) showJoinAlert(message, kind);
  else hideJoinAlert();
}

function showChat() {
  joinView.hidden = true;
  chatView.hidden = false;
  document.body.classList.add('is-chatting');
  roomTitle.textContent = state.room;
  document.title = `${state.room} · Kids Chat Room`;
  typingEl.textContent = '';
  chatError.hidden = true;
  hideJoinAlert();
}

function safeSend(payload) {
  const socket = state.socket;
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(payload));
  return true;
}

function closeSocket() {
  const socket = state.socket;
  state.socket = null;
  if (!socket) return;
  try {
    socket.close();
  } catch {
    /* already closed */
  }
}

function peopleLabel(count) {
  return count === 1 ? '1 person here' : `${count} people here`;
}

function renderMembers(list) {
  const members = Array.isArray(list) ? list.slice(0, 50) : [];
  chips.replaceChildren();
  for (const member of members) {
    if (!member || typeof member.nickname !== 'string' || typeof member.id !== 'string') continue;
    const item = document.createElement('li');
    item.className = `chip ${toneClass(member.colorIndex)}`;
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.textContent = member.nickname.slice(0, 24);
    item.append(dot, name);
    if (state.you && member.id === state.you.id) {
      const tag = document.createElement('span');
      tag.className = 'you-tag';
      tag.textContent = '(you)';
      item.append(tag);
    }
    chips.append(item);
  }
  peopleCount.textContent = peopleLabel(chips.children.length);
}

function formatTime(at) {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
  } catch {
    return '';
  }
}

function speechText(message, mine) {
  if (message.kind === 'system') return message.text;
  if (mine) return `You said: ${message.text}`;
  return `${message.nickname} says: ${message.text}`;
}

function speakIcon() {
  return speakTemplate.content.cloneNode(true);
}

function stickToBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function appendMessage(message, scroll) {
  if (!message || typeof message.id !== 'string' || typeof message.text !== 'string') return;
  if (message.kind !== 'chat' && message.kind !== 'system') return;
  if (!message.text || state.seen.has(message.id)) return;
  state.seen.add(message.id);

  const mine = Boolean(state.you && message.kind === 'chat' && message.nickname === state.you.nickname);
  const nearBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 120;

  const line = document.createElement('li');
  line.className = `line ${message.kind === 'system' ? 'system' : mine ? 'mine' : 'theirs'} ${toneClass(message.colorIndex)}`;
  line.dataset.id = message.id;

  if (message.kind === 'system') {
    const pill = document.createElement('p');
    pill.className = 'system-pill';
    pill.textContent = message.text.slice(0, 80);
    line.append(pill);
  } else {
    const wrap = document.createElement('div');
    wrap.className = 'bubble-wrap';
    const who = document.createElement('p');
    who.className = 'who';
    who.textContent = mine ? `${message.nickname} (you)` : message.nickname;
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    const text = document.createElement('p');
    text.className = 'text';
    text.textContent = message.text;
    bubble.append(text);
    const time = formatTime(message.at);
    if (time) {
      const stamp = document.createElement('time');
      stamp.className = 'time';
      stamp.dateTime = new Date(message.at).toISOString();
      stamp.textContent = time;
      bubble.append(stamp);
    }
    wrap.append(who, bubble);
    line.append(wrap);
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'speak';
  button.setAttribute('aria-label', 'Read aloud');
  button.append(speakIcon());
  const spoken = speechText(message, mine);
  button.addEventListener('click', () => speak(spoken, button));
  line.append(button);

  messagesEl.append(line);
  while (messagesEl.children.length > 200) {
    const first = messagesEl.firstElementChild;
    if (first?.dataset.id) state.seen.delete(first.dataset.id);
    first?.remove();
  }
  if (scroll && (mine || nearBottom)) requestAnimationFrame(stickToBottom);
  if (message.kind === 'system') live.textContent = message.text;
  else if (!mine) live.textContent = `${message.nickname} says ${message.text}`;
}

function renderHistory(list) {
  state.seen.clear();
  messagesEl.replaceChildren();
  if (Array.isArray(list)) {
    for (const message of list.slice(-200)) appendMessage(message, false);
  }
  requestAnimationFrame(stickToBottom);
}

function typingLabel(names) {
  const clean = names.map((name) => name.slice(0, 24));
  if (clean.length === 0) return '';
  if (clean.length === 1) return `${clean[0]} is typing…`;
  if (clean.length === 2) return `${clean[0]} and ${clean[1]} are typing…`;
  return `${clean[0]} and ${clean.length - 1} friends are typing…`;
}

function voiceScore(voice) {
  const blob = `${voice.name} ${voice.voiceURI} ${voice.lang}`.toLowerCase();
  let score = 0;
  if (voice.lang.toLowerCase().startsWith('en')) score += 10;
  if (/natural|neural|premium|enhanced/.test(blob)) score += 8;
  if (/siri|google/.test(blob)) score += 3;
  if (/espeak|compact|robot/.test(blob)) score -= 5;
  if (voice.default) score += 1;
  return score;
}

function voiceLabel(voice) {
  const natural = /natural|neural|premium|enhanced/i.test(`${voice.name} ${voice.voiceURI}`);
  const base = `${voice.name} (${voice.lang})`;
  return natural ? `${base} · natural` : base;
}

function rankedVoices() {
  const synth = window.speechSynthesis;
  if (!synth) return [];
  return [...synth.getVoices()].sort((a, b) => voiceScore(b) - voiceScore(a) || a.name.localeCompare(b.name));
}

function selectedVoice() {
  const voices = rankedVoices();
  if (!voices.length) return null;
  const saved = storageGet(STORAGE_VOICE);
  return voices.find((voice) => voice.voiceURI === saved) || voices[0];
}

function loadVoices() {
  const voices = rankedVoices();
  voiceSelect.replaceChildren();
  if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'Read aloud is not available';
    voiceSelect.append(option);
    voiceNote.hidden = false;
    voiceSample.disabled = true;
    return;
  }
  if (!voices.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'No voices on this device yet';
    voiceSelect.append(option);
    voiceNote.hidden = false;
    voiceSample.disabled = true;
    return;
  }
  voiceNote.hidden = true;
  voiceSample.disabled = false;
  const saved = storageGet(STORAGE_VOICE);
  for (const voice of voices) {
    const option = document.createElement('option');
    option.value = voice.voiceURI;
    option.textContent = voiceLabel(voice);
    voiceSelect.append(option);
  }
  if (voices.some((voice) => voice.voiceURI === saved)) voiceSelect.value = saved;
  else voiceSelect.value = voices[0].voiceURI;
}

function speak(text, button) {
  const synth = window.speechSynthesis;
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
    showChatError('Read aloud is not available on this device.');
    return;
  }
  if (button?.classList.contains('is-speaking')) {
    window.clearTimeout(speakTimer);
    synth.cancel();
    button.classList.remove('is-speaking');
    return;
  }
  window.clearTimeout(speakTimer);
  try {
    synth.cancel();
  } catch {
    /* ignore */
  }
  document.querySelectorAll('.speak.is-speaking').forEach((el) => el.classList.remove('is-speaking'));
  button?.classList.add('is-speaking');
  const utterance = new SpeechSynthesisUtterance(text);
  const voice = selectedVoice();
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = 'en-US';
  }
  utterance.rate = 0.95;
  utterance.pitch = 1;
  utterance.onend = () => button?.classList.remove('is-speaking');
  utterance.onerror = () => button?.classList.remove('is-speaking');
  speakTimer = window.setTimeout(() => {
    try {
      synth.speak(utterance);
    } catch {
      button?.classList.remove('is-speaking');
      showChatError('Read aloud is not available on this device.');
    }
  }, 60);
}

function stopTyping() {
  window.clearTimeout(typingTimer);
  if (!lastTypingPulse) return;
  lastTypingPulse = 0;
  safeSend({ type: 'typing', isTyping: false });
}

function pulseTyping() {
  if (!messageInput.value.trim()) {
    stopTyping();
    return;
  }
  const now = Date.now();
  if (now - lastTypingPulse > 800) {
    lastTypingPulse = now;
    safeSend({ type: 'typing', isTyping: true });
  }
  window.clearTimeout(typingTimer);
  typingTimer = window.setTimeout(stopTyping, 2500);
}

function refreshSend() {
  sendButton.disabled = messageInput.value.trim().length === 0;
}

function insertEmoji(emoji) {
  const start = messageInput.selectionStart ?? messageInput.value.length;
  const end = messageInput.selectionEnd ?? start;
  const next = messageInput.value.slice(0, start) + emoji + messageInput.value.slice(end);
  if (next.length > 200) {
    showChatError('That message is a bit long. Keep it under 200 characters.');
    return;
  }
  messageInput.value = next;
  const caret = start + emoji.length;
  messageInput.focus();
  messageInput.setSelectionRange(caret, caret);
  refreshSend();
  pulseTyping();
}

function buildEmoji() {
  for (const [label, emojis] of EMOJI_GROUPS) {
    const heading = document.createElement('p');
    heading.className = 'emoji-label';
    heading.textContent = label;
    const grid = document.createElement('div');
    grid.className = 'emoji-grid';
    for (const emoji of emojis) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'emoji';
      button.textContent = emoji;
      button.setAttribute('aria-label', emoji);
      button.addEventListener('click', () => insertEmoji(emoji));
      grid.append(button);
    }
    emojiBody.append(heading, grid);
  }
}

function hasFiles(event) {
  const transfer = event.dataTransfer;
  if (!transfer) return false;
  if (transfer.files && transfer.files.length > 0) return true;
  return [...(transfer.items || [])].some((item) => item.kind === 'file');
}

function handleServer(data) {
  if (!data || typeof data !== 'object') return;
  if (data.type === 'joined') {
    window.clearTimeout(state.failTimer);
    if (!data.you || typeof data.you.id !== 'string' || typeof data.you.nickname !== 'string') {
      state.sawJoinError = true;
      showJoinAlert('Could not join. Try again.');
      setJoining(false);
      closeSocket();
      return;
    }
    state.you = {
      id: data.you.id,
      nickname: data.you.nickname.slice(0, 24),
      colorIndex: data.you.colorIndex,
    };
    state.room = typeof data.room === 'string' ? data.room.slice(0, 40) : '';
    state.inRoom = true;
    state.sawJoinError = false;
    roomInput.value = state.room;
    nickInput.value = state.you.nickname;
    passwordInput.value = '';
    storageSet(STORAGE_ROOM, state.room);
    storageSet(STORAGE_NICK, state.you.nickname);
    setJoining(false);
    showChat();
    renderMembers(data.members);
    renderHistory(data.messages);
    return;
  }

  if (data.type === 'error' && !state.inRoom) {
    window.clearTimeout(state.failTimer);
    state.sawJoinError = true;
    showJoinAlert(friendly(data.message));
    setJoining(false);
    if (data.code === 'bad_password') {
      passwordInput.focus();
      passwordInput.select();
    }
    return;
  }

  if (!state.inRoom) return;

  if (data.type === 'presence') {
    renderMembers(data.members);
    if (data.message) appendMessage(data.message, true);
    return;
  }

  if (data.type === 'chat') {
    appendMessage(data.message, true);
    if (data.message && data.message.nickname === state.you?.nickname) state.lastSent = '';
    return;
  }

  if (data.type === 'typing') {
    const names = Array.isArray(data.names)
      ? data.names.filter((name) => typeof name === 'string').slice(0, 8)
      : [];
    typingEl.textContent = typingLabel(names);
    return;
  }

  if (data.type === 'error') {
    showChatError(friendly(data.message));
    if (['rate_limit', 'link', 'too_long', 'empty'].includes(data.code) && !messageInput.value && state.lastSent) {
      messageInput.value = state.lastSent;
      refreshSend();
    }
  }
}

function connectAndJoin(room, password, nickname) {
  closeSocket();
  state.sawJoinError = false;
  state.leaving = false;
  state.inRoom = false;
  setJoining(true);
  hideJoinAlert();

  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  let socket;
  try {
    socket = new WebSocket(`${proto}://${location.host}/ws`);
  } catch {
    setJoining(false);
    showJoinAlert('Could not connect. Try again.');
    return;
  }
  state.socket = socket;
  window.clearTimeout(state.failTimer);
  state.failTimer = window.setTimeout(() => {
    if (!state.inRoom && state.socket === socket) {
      state.sawJoinError = true;
      showJoinAlert('Hmm, that is taking too long. Try again.');
      setJoining(false);
      closeSocket();
    }
  }, 8000);

  socket.addEventListener('open', () => {
    if (state.socket !== socket) return;
    socket.send(JSON.stringify({ type: 'join', room, password, nickname }));
  });

  socket.addEventListener('message', (event) => {
    if (state.socket !== socket) return;
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }
    handleServer(data);
  });

  socket.addEventListener('close', () => {
    if (state.socket !== socket) return;
    state.socket = null;
    window.clearTimeout(state.failTimer);
    setJoining(false);
    if (state.inRoom && !state.leaving) {
      state.inRoom = false;
      showJoin('The connection stopped. Join again with the same password.', 'notice');
      return;
    }
    if (!state.inRoom && !state.sawJoinError && !state.leaving) {
      showJoinAlert('Could not connect. Try again.');
    }
  });
}

function leaveRoom() {
  state.leaving = true;
  state.inRoom = false;
  stopTyping();
  safeSend({ type: 'leave' });
  closeSocket();
  state.leaving = false;
  setJoining(false);
  typingEl.textContent = '';
  showJoin('You left the room. You can come back with the same password.', 'notice');
}

function openDialog(dialog) {
  if (typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
}

togglePassword.addEventListener('click', () => {
  const show = passwordInput.type === 'password';
  passwordInput.type = show ? 'text' : 'password';
  togglePassword.textContent = show ? 'Hide' : 'Show';
  togglePassword.setAttribute('aria-pressed', String(show));
});

joinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const room = roomInput.value;
  const password = passwordInput.value;
  const nickname = nickInput.value;
  if (!room.trim() || !password.trim() || !nickname.trim()) {
    showJoinAlert('Add a room name, a room password, and a nickname.');
    return;
  }
  connectAndJoin(room, password, nickname);
});

composer.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = messageInput.value;
  if (!text.trim() || !state.inRoom) return;
  state.lastSent = text;
  messageInput.value = '';
  refreshSend();
  stopTyping();
  safeSend({ type: 'message', text });
  messageInput.focus();
});

messageInput.addEventListener('input', () => {
  refreshSend();
  pulseTyping();
});

messageInput.addEventListener('paste', (event) => {
  const items = event.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.kind === 'file' || (item.type && item.type.startsWith('image/'))) {
      event.preventDefault();
      showChatError('This room is for words and emoji.');
      return;
    }
  }
});

emojiButton.addEventListener('click', (event) => {
  event.stopPropagation();
  const willOpen = emojiPanel.hidden;
  emojiPanel.hidden = !willOpen;
  emojiButton.setAttribute('aria-expanded', String(willOpen));
});

emojiClose.addEventListener('click', closeEmoji);

document.addEventListener('click', (event) => {
  if (emojiPanel.hidden) return;
  if (emojiPanel.contains(event.target) || emojiButton.contains(event.target)) return;
  closeEmoji();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeEmoji();
});

window.addEventListener('dragover', (event) => {
  if (hasFiles(event)) event.preventDefault();
});

window.addEventListener('drop', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  if (state.inRoom) showChatError('This room is for words and emoji.');
});

settingsButton.addEventListener('click', () => {
  loadVoices();
  openDialog(settingsDialog);
});

settingsDone.addEventListener('click', () => settingsDialog.close());
settingsDialog.addEventListener('click', (event) => {
  if (event.target === settingsDialog) settingsDialog.close();
});

voiceSelect.addEventListener('change', () => {
  if (voiceSelect.value) storageSet(STORAGE_VOICE, voiceSelect.value);
});

voiceSample.addEventListener('click', () => {
  if (voiceSelect.value) storageSet(STORAGE_VOICE, voiceSelect.value);
  speak('Hi! I can read messages in this room.');
});

leaveButton.addEventListener('click', () => openDialog(leaveDialog));
stayButton.addEventListener('click', () => leaveDialog.close());
confirmLeave.addEventListener('click', () => {
  leaveDialog.close();
  leaveRoom();
});
leaveDialog.addEventListener('click', (event) => {
  if (event.target === leaveDialog) leaveDialog.close();
});

if (window.speechSynthesis) {
  window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
  loadVoices();
}

buildEmoji();
roomInput.value = storageGet(STORAGE_ROOM) || '';
nickInput.value = storageGet(STORAGE_NICK) || '';
refreshSend();
