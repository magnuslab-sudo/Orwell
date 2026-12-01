# orwell-bot: webhooks for Orwell

Orwell channels are end-to-end encrypted. The server cannot read a channel, and
it cannot post into one. So a webhook needs a small program that is a member of
the channel and encrypts each post like any client does. That program is
`orwell-bot`.

You run it next to your services (a CI runner, a monitoring box, a home server).
It holds its own Orwell account. It listens on a local HTTP port. It posts into
the channel the text that it gets on that port.

```
your service --HTTP POST (local)--> orwell-bot --encrypted--> Orwell server --> channel members
```

## What you need

- Node.js 22 or later.
- This repository, built: `npm ci && npx tsc -b` at the root.
- An invite link to the channel, made by a member who may invite.
- A member of the channel who is online when the bot joins. The bot is a new
  member like any other: a member's app lets it in.

## 1. Create the bot

The vault password protects the bot's keys on disk. Keep it in a file that only
you can read, or in the environment. Never put it on the command line.

```sh
umask 077
printf '%s' 'a long and random password' > ~/.orwell-bot-password
export ORWELL_BOT_PASSWORD_FILE=~/.orwell-bot-password

node apps/bot/dist/cli.js init \
  --invite 'https://orwell.pt/app/convite#…' \
  --name 'CI' \
  --dir ~/orwell-bot
```

`init` makes the account on the server of the invite, asks to join the channel,
and waits up to one minute for a member to let it in. It writes three files in
the folder, readable by you only:

| File | What it holds |
|---|---|
| `vault.orwv` | The encrypted vault: the account keys and the channel state. |
| `bot.json` | The server, the bot's address and its name. Nothing secret. |
| `token` | The token of the local port. Keep it secret. |

On a server that asks for a registration code, add
`--registration-code <code>`.

## 2. Run it

```sh
node apps/bot/dist/cli.js run --dir ~/orwell-bot
```

It listens on `127.0.0.1:8790`. Use `--port` for another port. It listens on
loopback only. To listen on another address, add `--host <address>
--allow-network`, and put a TLS proxy in front: the text and the token travel in
clear on that port.

If no member let the bot in during `init`, keep `run` going: a member who comes
online lets it in.

Give the bot's role the right to write in the rooms where it posts. The bot is a
normal member: the channel's roles and room rules apply to it.

## 3. Post

```sh
curl -sS -X POST http://127.0.0.1:8790/post \
  -H "Authorization: Bearer $(cat ~/orwell-bot/token)" \
  -H 'Content-Type: application/json' \
  -d '{"channel":"My community","text":"Build passed"}'
```

The answer is `202 {"id":"…","queued":true}`. The post goes out in order, one at
a time. If the bot is offline, or the server asks it to slow down, the post
waits and goes out later.

`channel` is the channel name or its address (`!…:server`). `room` is optional:
a text room name or id. Without it, the post goes to the channel's default room.

```sh
curl -sS -X POST http://127.0.0.1:8790/post \
  -H "Authorization: Bearer $(cat ~/orwell-bot/token)" \
  -H 'Content-Type: application/json' \
  -d '{"channel":"My community","room":"deploys","text":"Release 2.4 is live"}'
```

### Other routes

| Route | Answer |
|---|---|
| `GET /status` | `{"connected":true,"waiting":0}` |
| `GET /channels` | The channels and rooms of the bot, with names and addresses. |

All routes need the token. A token in the URL does not count.

### Errors

The answer is JSON: `{"error":"<sentence>","code":"<code>"}`.

| Status | Code | Cause |
|---|---|---|
| 400 | `bad-json`, `bad-request` | The body is not JSON, or a field is missing. |
| 400 | `voice-room` | The room is a voice room. |
| 401 | `unauthorized` | The token is missing or wrong. |
| 403 | `not-allowed` | The bot may not write in that room. |
| 404 | `unknown-channel`, `unknown-room` | The bot is not in that channel, or the room does not exist. |
| 409 | `ambiguous-channel`, `ambiguous-room` | Two channels or rooms have that name. Use the address or the id. |
| 413 | `too-large` | The text is over 16,000 characters, or the body is over 64 KiB. |
| 503 | `queue-full` | 1,000 posts wait already. |

## What the bot logs

One line per request: the time, the method, the path, the status, the duration.
And the connection state. Never the token, the text, or the channel.

## Limits of this version

- The queue is in memory. If the bot stops, posts that still wait are lost.
  A persistent queue comes in a later version.
- Text only. No attachments, no mentions.
- One bot per folder. For two channels, use one bot in both channels (one
  invite each, then `GET /channels`), or two folders.
- The bot keeps the history of its channels in its vault, like any member.

## Run it as a service

A `systemd` unit:

```ini
[Unit]
Description=orwell-bot
After=network-online.target

[Service]
User=orwellbot
Environment=ORWELL_BOT_PASSWORD_FILE=/home/orwellbot/.orwell-bot-password
ExecStart=/usr/bin/node /opt/orwell/apps/bot/dist/cli.js run --dir /home/orwellbot/orwell-bot
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

## Run it in Docker

The image is a target of `infra/Dockerfile`. From the repository root:

```sh
docker build -f infra/Dockerfile --target bot -t orwell-bot .
```

The bot's folder lives in a volume, mounted at `/data`. Make the bot once,
then run it:

```sh
docker volume create orwell-bot
printf '%s' 'a long vault password' > bot-password && chmod 600 bot-password

docker run --rm -it -v orwell-bot:/data -v "$PWD/bot-password:/run/bot-password:ro" \
  -e ORWELL_BOT_PASSWORD_FILE=/run/bot-password \
  orwell-bot init --invite '<invite link>' --name 'CI' --dir /data

docker run -d --name orwell-bot --restart unless-stopped \
  -v orwell-bot:/data -v "$PWD/bot-password:/run/bot-password:ro" \
  -e ORWELL_BOT_PASSWORD_FILE=/run/bot-password \
  -p 127.0.0.1:8790:8790 orwell-bot
```

Inside the container the bot listens on every interface, so the port mapping
decides who can reach it. Keep `127.0.0.1:` in front of the port: then only
programs on this computer can post. The token is in the volume
(`docker run --rm -v orwell-bot:/data --entrypoint cat orwell-bot /data/token`).

The image runs as the `node` user and has no shell tools beyond the Node base
image. The patched MLS library is checked at build time
(`patches/verificar.mjs`).

## Tests

- `npx vitest run --root apps/bot`: the local port, the queue, the targets, and
  two tests against a real server (`bot.rede.test.ts`).
- `node scripts/e2e-bot.mjs`: the real command line and a real `curl` against a
  disposable server; a second account reads the post.
