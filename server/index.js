import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createRoomStore } from './rooms.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, '..', 'public');

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
};

function clientIp(req) {
  if (process.env.TRUST_PROXY === '1') {
    const header = req.headers['x-forwarded-for'];
    if (typeof header === 'string' && header.trim()) {
      return header.split(',')[0].trim().slice(0, 80);
    }
  }
  return req.socket.remoteAddress || 'unknown';
}

function sendJson(ws, payload, done) {
  if (ws.readyState !== 1) {
    if (done) done();
    return;
  }
  ws.send(JSON.stringify(payload), () => {
    if (done) done();
  });
}

function sendErrorAndClose(ws, payload) {
  sendJson(ws, payload, () => {
    try {
      ws.close();
    } catch {
      /* already closing */
    }
  });
}

export function start({ port = 0, host = '127.0.0.1' } = {}) {
  const store = createRoomStore();
  const sockets = new Map();
  const joinAttempts = new Map();

  function allowJoin(ip) {
    const now = Date.now();
    const recent = (joinAttempts.get(ip) || []).filter((stamp) => now - stamp < 60_000);
    if (recent.length >= 100) {
      joinAttempts.set(ip, recent);
      return false;
    }
    recent.push(now);
    joinAttempts.set(ip, recent);
    if (joinAttempts.size > 5000) {
      for (const [key, times] of joinAttempts) {
        if (times.every((stamp) => now - stamp >= 60_000)) joinAttempts.delete(key);
      }
    }
    return true;
  }

  function broadcast(roomKey, payload, exceptId = null) {
    const room = store.getRoom(roomKey);
    if (!room) return;
    const data = JSON.stringify(payload);
    for (const id of room.members.keys()) {
      if (id === exceptId) continue;
      const ws = sockets.get(id);
      if (ws && ws.readyState === 1) ws.send(data);
    }
  }

  function sendTyping(roomKey) {
    const room = store.getRoom(roomKey);
    if (!room) return;
    for (const id of room.members.keys()) {
      const ws = sockets.get(id);
      if (!ws || ws.readyState !== 1) continue;
      sendJson(ws, { type: 'typing', names: store.typingNames(roomKey, id) });
    }
  }

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    for (const [key, value] of Object.entries(securityHeaders)) res.setHeader(key, value);
    next();
  });
  app.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    res.status(405).type('text/plain').send('This room is for words and emoji.');
  });
  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use(
    express.static(publicDir, {
      index: 'index.html',
      dotfiles: 'ignore',
      setHeaders(res, filePath) {
        if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-store');
      },
    }),
  );
  app.use((_req, res) => {
    res.status(404).type('text/plain').send('Page not found.');
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

  wss.on('connection', (ws, req) => {
    if (wss.clients.size > 200) {
      sendErrorAndClose(ws, {
        type: 'error',
        code: 'full',
        message: 'The chat is full right now. Try again soon.',
      });
      return;
    }

    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    let memberId = null;
    const ip = clientIp(req);
    const joinTimer = setTimeout(() => {
      if (!memberId) {
        try {
          ws.close();
        } catch {
          /* socket already closing */
        }
      }
    }, 15_000);

    function finish() {
      clearTimeout(joinTimer);
      if (!memberId) return;
      const id = memberId;
      memberId = null;
      sockets.delete(id);
      const result = store.leave(id);
      if (!result) return;
      broadcast(result.roomKey, {
        type: 'presence',
        members: result.members,
        message: result.systemMessage,
      });
      sendTyping(result.roomKey);
    }

    ws.on('message', (buf) => {
      let data;
      try {
        data = JSON.parse(buf.toString());
      } catch {
        return;
      }
      if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;

      try {
        if (!memberId) {
          if (data.type !== 'join') return;
          if (!allowJoin(ip)) {
            sendErrorAndClose(ws, {
              type: 'error',
              code: 'rate_limit',
              message: 'Too many tries. Wait a moment and try again.',
            });
            return;
          }
          const result = store.join({
            roomName: data.room,
            password: data.password,
            nickname: data.nickname,
          });
          if (!result.ok) {
            sendErrorAndClose(ws, { type: 'error', code: result.code, message: result.message });
            return;
          }
          memberId = result.memberId;
          sockets.set(memberId, ws);
          clearTimeout(joinTimer);
          sendJson(ws, {
            type: 'joined',
            room: result.roomName,
            you: result.you,
            members: result.members,
            messages: result.messages,
          });
          broadcast(
            result.roomKey,
            {
              type: 'presence',
              members: result.members,
              message: result.systemMessage,
            },
            memberId,
          );
          return;
        }

        if (data.type === 'message') {
          const result = store.postMessage(memberId, data.text);
          if (!result.ok) {
            sendJson(ws, { type: 'error', code: result.code, message: result.message });
            return;
          }
          broadcast(result.roomKey, { type: 'chat', message: result.message });
          if (result.typingCleared) sendTyping(result.roomKey);
          return;
        }

        if (data.type === 'typing') {
          const result = store.setTyping(memberId, Boolean(data.isTyping));
          if (result.ok && result.changed) sendTyping(result.roomKey);
          return;
        }

        if (data.type === 'leave') {
          finish();
          ws.close();
        }
      } catch (err) {
        console.error('chat handler error', err instanceof Error ? err.name : 'error');
      }
    });

    ws.on('close', finish);
    ws.on('error', () => {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (client.isAlive === false) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      try {
        client.ping();
      } catch {
        client.terminate();
      }
    }
  }, 30_000);
  heartbeat.unref();

  const sweeper = setInterval(() => {
    store.sweepEmpty();
    for (const roomKey of store.expireTyping()) sendTyping(roomKey);
  }, 1000);
  sweeper.unref();

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const address = server.address();
      const actualPort = typeof address === 'object' && address ? address.port : port;
      console.log(`Kids Chat Room listening on ${actualPort}`);
      resolve({
        port: actualPort,
        async close() {
          clearInterval(heartbeat);
          clearInterval(sweeper);
          for (const client of wss.clients) client.terminate();
          await new Promise((done) => wss.close(() => done()));
          await new Promise((done) => server.close(() => done()));
        },
      });
    });
  });
}

const isDirect =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirect) {
  const port = Number(process.env.PORT) || 47231;
  start({ port, host: '0.0.0.0' }).catch((err) => {
    console.error('Could not start Kids Chat Room');
    console.error(err instanceof Error ? err.message : 'listen failed');
    process.exit(1);
  });
}
