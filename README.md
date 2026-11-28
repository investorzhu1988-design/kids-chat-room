# Kids Chat Room

A kid-safe chat room for a few friends on phones, tablets, and laptops. There are no accounts. A child types a room name, a room password, and a nickname, then taps Join.

The first person to open a room sets its password. Everyone else has to type that same password. The server stores only a salted [scrypt](https://en.wikipedia.org/wiki/Scrypt) hash of the password, never the password itself.

Rooms and messages live in memory on one server process:

- Only the latest 200 messages are kept.
- When the last person leaves, the room is deleted about 30 minutes later.
- Restarting the server clears every room.

Messages are text and a small set of emoji. The server replaces profanity with ★★★ and refuses links. There is no way to upload a picture or a file. Nothing here is analytics, ads, or a third-party tracker. The Fredoka font is bundled under the SIL Open Font License (`public/fonts/OFL.txt`).

## Run it on this computer

You need Node.js 20 or newer.

```bash
npm install
npm start
```

Open [http://localhost:47231](http://localhost:47231).

### Two kids on the same Wi-Fi

1. On the computer running the app, find its address: `hostname -I` on Linux, `ipconfig` on Windows, or System Settings → Network on a Mac.
2. On each tablet or phone, open `http://THAT-ADDRESS:47231` (for example `http://192.168.1.20:47231`).
3. If the page will not load, allow port **47231** through the computer's firewall.
4. Share the room name and room password out loud. The first child to tap Join chooses the password. The others type the same one.

A room name and a nickname stay on that device so they are easy to type again. The password is not saved.

## Tests

```bash
npx playwright install chromium
npm test
```

`npm run test:unit` checks the filter, room rules, and two WebSocket clients. `npm run test:e2e` opens two browser sessions against the app.

## Safety details

- Room names are 2–24 characters. Nicknames are 2–16 characters, unique in the room, and checked by the same word filter.
- Messages are limited to 200 characters. A connection can send about 10 messages in 10 seconds, with a short pause between them.
- Links, email addresses, `javascript:` and `data:` URLs are rejected. HTML tags are stripped.
- Each person's nickname has its own color. Your messages sit on the right. A speaker button reads a message aloud with the Web Speech API. The voice you pick is remembered in `localStorage` on that device.
- "Leave room" drops you out immediately. Closing the tab does the same. A quiet connection is dropped after a missed heartbeat.

Use a single server process. Messages are not shared across multiple instances.

## Deploy so friends on other networks can join

This environment does not have a logged-in host account, so the app is ready to deploy but not already on a public URL.

### Docker

```bash
docker build -t kids-chat-room .
docker run --rm -p 8080:8080 kids-chat-room
```

Open [http://localhost:8080](http://localhost:8080).

### Render

1. Push this project to a Git repository Render can read.
2. In the [Render dashboard](https://dashboard.render.com), choose **New** → **Blueprint** and select the repo. Render reads `render.yaml`.
3. Or create a **Web Service** by hand: runtime **Node**, build command `npm install --omit=dev`, start command `npm start`, health check path `/health`.
4. Leave the instance count at **1**. Do not scale horizontally. Rooms only exist inside one process.
5. Open the `https://…onrender.com` URL Render gives you and share that with the other families.

The free instance sleeps after a stretch of no visitors. The first visit wakes it up, and sleeping clears the rooms. Set `TRUST_PROXY` to `1` (already in `render.yaml`) so the service sees each visitor's address.

### Fly.io

1. Install [flyctl](https://fly.io/docs/flyctl/install/) and run `fly auth login`.
2. Change `app` in `fly.toml` to a name that is still free.
3. From this folder run `fly launch --no-deploy` and skip adding a database, then `fly deploy`.
4. Keep one machine (`fly scale count 1`). `min_machines_running = 1` keeps the room in memory. Turning auto-stop on will wipe rooms whenever the machine sleeps.
5. Share the `https://YOUR-APP.fly.dev` URL.

WebSockets work on Render and Fly without extra proxy settings. The page and the socket stay on the same host.
