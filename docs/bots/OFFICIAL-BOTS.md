# Official bots

The first official bots of Orwell, and the Marketplace where people find them.

| Bot | What it does |
|---|---|
| `rss` | Posts new items of RSS and Atom feeds into a room. |
| `github` | Posts new releases, issues and pull requests of GitHub repositories (polling, or signed webhooks). |
| `uptime` | Checks web addresses and posts "Down" and "Up again" on a change of state only. |
| `welcome` | Greets new members, posts the rules once, and gives a role to members who accept them by reaction. |

## Why a bot is a member

A channel is end-to-end encrypted. The server cannot read it and cannot post
into it. So every bot is an Orwell account, a member of the channel like a
person, that encrypts each post like any client. The bot reads only what a
member reads, and its role decides where it may write. A bot never runs on the
Orwell server and never reads content there.

## Architecture

One plugin code, two runtimes.

```
packages/protocol/src/officialBots.ts   catalogue, permissions manifests, config schema (shared by app and host)
apps/official-bots/src/                 the plugins and the host (browser-safe)
  rss.ts  github.ts  uptime.ts  welcome.ts   one plugin per bot
  runner.ts                                  startHost: one process, many plugins, one send cap per channel
  session.ts                                 startLocalBots: the same plugins on a plain client Session
  localManager.ts, localPort.ts              Run on this device: bot accounts kept on the device, the bridge port
  node.ts -> fileStore.ts, githubWebhook.ts  Node-only parts of the hosted runtime
  cli.ts                                     orwell-official-bots (hosted runtime, and owner-run today)
apps/bot/                                    orwell-bot: the account, the vault, the send queue (reused)
apps/web/src/local-bots.ts                   the page's host (IndexedDB for bot vaults)
apps/client/src/main/local-bots.ts           the desktop main process's host (files for bot vaults)
packages/ui/src/screens/marketplace/         the Marketplace destination
```

**Recommendation: one process per bot account, with plugins.** One account is
the unit the server already knows (one member, one vault, one queue). Several
bots in one account share its send cap, so a single limiter per channel keeps
the account under the server's limits. One process per bot would multiply
accounts, vaults and connections for no gain.

The plugins see only a narrow context: `post` (through the limiter), a state
store, `fetch`, a clock and a log. The welcome bot also gets `Community`
(members, reactions, roles of its channel). A plugin cannot do what its
context does not hand it, which keeps the manifest true.

### Runtimes

| | Run on this device (`runtime: "local"`) | Host on our servers (`runtime: "hosted"`) |
|---|---|---|
| Status | Default, and the only choice today. | Paid service. Shown in the app, disabled, "Coming soon". |
| Where | The installer's device. | Orwell's bot host: a separate machine, never the Orwell server. |
| Keys | On the installer's device. | A hosted bot is a member whose keys live on the bot host. |
| Uptime | Stops when the app (or the program) stops. The app warns for the uptime bot. | All the time. |
| GitHub webhooks | Not possible (no reachable port). Polling only. | Yes (`githubWebhook.ts`). |
| Code | `LocalBotsManager` (`localManager.ts`) on `startLocalBots`, browser-safe. | `orwell-official-bots run` (`cli.ts`). |

The hosted runtime is host-agnostic: one process, a config file and a state
folder, no dependency on the Orwell server's database or file system. A test
(`browserSafe.test.ts`) keeps the browser entry free of Node modules.

**Catch-up after a stop.** State survives a restart. RSS and GitHub read from
their saved state, so items that came out while the bot was off are posted on
the next start (RSS at most `maxItemsPerRead` per
read, GitHub at most 5; the rest counted in one line). The
welcome bot compares the members with the ones it saved, so a member who
joined while it was off is greeted on the next start. A reaction to the rules
made while it was off arrives with the channel's history and is handled then;
the role check is idempotent. The uptime bot cannot know what happened while it
was off: it checks again from the start.

## Run on this device

"Add to channel" is one form: profile photo (cropped and compressed like the
person's avatar: 256 px, 96 KB), bot name, channel, room, and the bot's own
settings. Each field is checked with a short sentence tied to it. Then
`LocalBotsManager`:

1. makes a new Orwell account for the bot on this device: its own vault,
   encrypted with a random password, with that name and photo as its profile;
2. redeems a one-use invite (one hour) that the person's session made, and the
   person's session, online in the same app, lets it in;
3. saves a record in the person's own vault (`localBots`): the configuration,
   the password of the bot's vault and the plugin state. The bot's vault bytes
   stay on the device (IndexedDB `orwell-local-bots` on the web, files in
   `local-bots/<account>/` on the desktop). The bot's keys never leave the
   device and are as safe as the person's;
4. runs the plugins while the app is open.

**The bots sign in with the person.** Unlock or sign in: the app calls
`start`, and the installed bots start. Lock, sign out, close, "Switch account"
on the desktop, or a tab that loses the vault: the bots stop first, then the
vault locks. The records live in the person's vault, so another account on the
same device never sees or starts them.

**On/Off.** Each bot has a switch. Off stops it and keeps it off: the ids of
the bots switched off are an account preference (`bots.off`), end-to-end
encrypted, on every device of the account, so Off survives a restart. On starts
it.

**Edit.** Photo, name and settings change later; the new profile goes out from
the bot's own account. The channel stays (a bot moves to another channel by
remove and add). The room is where the bot posts in its channel: a text room
needs no join of its own, so a new room is a new target, and the bot stays a
member of the channel. New rules, or another accept emoji, on the welcome bot
go out as a new message in the room; from then on only a reaction to that one
gives the role. The old message stays: delete it if it confuses.

**In a browser, only bots that read nothing outside Orwell.** The page's
Content-Security-Policy lets it connect only to its own server
(`connect-src 'self'`), and most sites send no CORS headers. So in a browser
the RSS, GitHub and uptime cards say to use the app for Windows or macOS, and
the port refuses them (`OFFICIAL_BOT_NEEDS_DESKTOP`, Error 873). The welcome
bot runs in a browser. **Never in the public Orwell community** (it has no MLS
group): the app does not offer it, the manager refuses to install there and the
outlet refuses to post there (`OFFICIAL_BOT_PUBLIC_COMMUNITY_REFUSED`, Error 872).

**Where.** Web: in the page. Desktop: in the main process, behind IPC
(`local-bots:*`, `event:local-bots`); the renderer never holds a bot's key.
**Multi-tab rule:** only the tab that owns the vault runs bots (`canRun` in
`localBotsPort`); another tab gets `{ ok: false }` and shows them stopped.

**Status** per bot, in words on the screen: Starting, Waiting for a member to
let it in, Running, Stopped (another tab runs it), Off, Error (with the error
code). **Remove bot** stops
it, leaves the channel, and deletes its vault and record from the device. With
no connection, the bot goes from the list at once and leaves the channel when
the connection returns, also after a restart: until then its record says
`removing`, and its vault stays, because only its own account can ask to leave.
An install that fails after the bot got its seat ends the same way.

**Deleting the account.** On the desktop and on the web, every bot of this
device leaves its channel first, and its vault goes (`removeAll`). If a bot
cannot leave, the account stays and the person reads Error 115. A bot that
already failed once does not hold the account a second time: its vault goes,
and a moderator removes the member.

**The account file does not carry the bots.** They run on this device, and
their vaults stay here. A device that imports the file starts with no bots, also
from a file of an older version that still names them.

### Advanced: run the bots yourself

Not in the app. For a server you run, the same plugins run in the hosted
runtime with `orwell-bot` (see `apps/bot/README.md`):

```sh
orwell-bot init --invite '<invite>' --name 'News' --dir ./orwell-rss-bot
orwell-official-bots run --dir ./orwell-rss-bot --config ./orwell-rss-bot.json
```

`GITHUB_TOKEN` in the environment raises GitHub's limit (60 requests per hour
without it). It is never in the config file. Webhooks work only here.

## Configuration format

The app writes it; the host reads it with the same schema
(`parseOfficialBotsFile`). Several files can be given with `--config`.

```json
{
  "version": 1,
  "bots": [
    {
      "bot": "rss",
      "channel": "!abc…:orwell.pt",
      "rooms": ["news"],
      "name": "News",
      "runtime": "local",
      "settings": { "feeds": [{ "url": "https://example.org/feed.xml", "intervalMinutes": 15 }], "maxItemsPerRead": 5 }
    }
  ]
}
```

Settings per bot: `rss` (feeds, interval 5 to 1440 min), `github` (`mode`
poll or webhook, repos `owner/name` with events releases, issues, pulls,
`webhookSecret`, `webhookPort`), `uptime` (checks with interval 30 to 3600 s,
timeout, `failuresBeforeDown`, `successesBeforeUp`), `welcome` (`welcomeText`
with `{member}`, `rulesText`, `acceptEmoji`, optional `role`). Only http and
https URLs, without a user name or password.

## Permissions manifest

Each bot has a manifest in `OFFICIAL_BOT_MANIFESTS`. The app shows it on the
card before anyone adds the bot; a future marketplace shows the same for
third-party bots, and a reviewer checks the code against it.

| Bot | Reads | Sends | Connects to | Needs |
|---|---|---|---|---|
| rss | nothing | messages | the feed URLs | write in its rooms |
| github | nothing | messages | GitHub API; webhooks (hosted) | write in its rooms |
| uptime | nothing | messages | the checked URLs | write in its rooms |
| welcome | member joins; reactions to its own rules message | messages, mentions, role assignments | nothing | write; `gerircargos` |

The card also says where the bot runs, and that a hosted bot is a member
whose keys live on Orwell's bot host.

## State

`StateStore` with one scope per entry (`bot:channel:rooms`). Hosted: one JSON
file, `official-bots-state.json`, 0600, written atomically at most once per
second. On this device: in the bot's record in the person's vault, written at
most once per second and on stop. It
holds seen item ids (last 500 per source), HTTP validators (ETag,
Last-Modified), the last state of each check, the members already greeted and
the id and a digest of the rules message. No message text, no secret. Losing it is safe: the first
read of each source marks what is there as seen and posts nothing.

## Rate limits

The server caps sends per account (the public room: 30 per minute) and closes
a connection that keeps sending into a refusal. Each bot account sends at
most 20 per minute into one channel (`OFFICIAL_BOT_SENDS_PER_MINUTE`), all its
plugins together, role assignments included. Over the cap a send waits; it is
never dropped. Sources are read with their own intervals, `Retry-After` and
GitHub's `x-ratelimit-reset`. A read posts at most `maxItemsPerRead` items.

## Failure handling

- A failed read waits longer each time: the interval doubled per failure, up to
  six hours, never less than what the source asked. The log says it once.
- State is written before posting: a crash may skip an item, never repeat one.
- Offline, posts wait in the bot's queue and go out in order when the
  connection comes back (`apps/bot` `FilaDeEnvio`).
- The welcome bot without the power to give the role logs it once and keeps
  greeting.
- A webhook with a bad signature gets 401 and posts nothing.
- Logs carry no message text, no member address, no token or secret.

## The Marketplace

A destination of its own: a rail button after Friends on the computer, a tab
between Friends and You on the phone. Its sub-menu is a tablist: Featured,
Bots, Themes, Emojis, Community. Featured and Bots are live; the others say
"Coming soon". Only who may invite people to a channel can add a bot; everyone
else sees the catalogue read only.

The model (`screens/marketplace/catalogue.ts`) is built to grow:

- **Sections** carry `scope`: `community` (bots, emoji packs, templates) or
  `account` (themes), and `status` (`live`, `coming-soon`). Future sections are
  planned with one of these two scopes.
- **Items** carry `featured` (the Featured curation, a static list in code for
  now) and `entitlement` (`free` today; a paid kind joins the union later).
- **Entitlements** of the account (`hostedBots: false` for everyone today) gate
  "Host on our servers". Turning it on is a data change plus the payment flow.

## What changes with 1.4.7 roles

The welcome bot uses `Session.assignRoles` and `rolesFor` as on 1.4.6. In
1.4.7 the role list locks Founder on top and Everyone at the bottom, a role's
rank is a whole number in a fixed range (the server refuses others), and author
stamps are bounded (a state stamp more than 10 minutes past the event is
refused). None of these change the bot's calls: it sends the whole role list of
the member, with a fresh stamp from the session. In the public room, role
events follow the server's verdict; a bot is not added to the public room.

## Tests

- `npx vitest run --root apps/official-bots`: the plugins with a fake `fetch`
  (no network), the limiter, the host, the browser-safe guard, the multi-tab
  gate of the port, and tests against a disposable local server: the hosted
  runtime (RSS, welcome, rules, role by reaction), the plugins on a plain
  client session, and the in-app runtime (`localManager.network.test.ts`:
  install, the person lets the bot in, stop and start again, RSS posts the item
  that came out meanwhile, remove leaves the channel).
- `npx vitest run --root packages/protocol src/officialBots.test.ts`: the schema.
- `npx vitest run --root packages/ui src/screens/marketplace src/App.telemovel.test.tsx`:
  the tabs (keyboard, screen reader roles), the cards, install, status and
  remove through the bridge port, phone and computer.
