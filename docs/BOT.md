# Webhooks: orwell-bot

Orwell channels are end-to-end encrypted, so the server cannot post into a
channel. A webhook goes through `orwell-bot`: a small program with its own
Orwell account, a member of the channel, that listens on a local HTTP port and
posts the text it receives, encrypted like any client.

The guide, with the `curl` example, is in [`apps/bot/README.md`](../apps/bot/README.md).

The short form:

```sh
node apps/bot/dist/cli.js init --invite '<invite link>' --name 'CI' --dir ~/orwell-bot
node apps/bot/dist/cli.js run --dir ~/orwell-bot
curl -sS -X POST http://127.0.0.1:8790/post \
  -H "Authorization: Bearer $(cat ~/orwell-bot/token)" \
  -H 'Content-Type: application/json' \
  -d '{"channel":"My community","text":"Build passed"}'
```

The bot is a normal member. A member of the channel lets it in, like any
invitee, and the channel's roles decide where it may write.

In Docker: `docker build -f infra/Dockerfile --target bot -t orwell-bot .`, then
see "Run it in Docker" in the guide. Publish the port on `127.0.0.1` only.
