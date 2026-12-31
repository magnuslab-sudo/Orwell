# Threat model

This document says what Orwell protects and what it does not. A privacy
product that only lists its strengths is marketing. If the code breaks a claim
made here, that is a bug: SECURITY.md says how to tell me.

Paths are relative to the repository root. Identifiers are cited as they are in
the code, mostly in Portuguese.

## Who we defend against

- **The homeserver operator.** Curious at best, hostile at worst: breached,
  compelled by a court, or nosy. The main adversary, because it is the one every
  centralised chat asks you to trust.
- **A peer homeserver.** It carries federated traffic and should learn less than
  your own server.
- **A network observer.** An ISP, a hostile Wi-Fi, a national gateway.
- **A removed member.** Someone who was in a channel and no longer is.
- **Opportunistic malware** that copies profile folders. The desktop app resists
  it even with the session remembered: the key is wrapped by `safeStorage`
  (Keychain, DPAPI), so a copied folder does not open. The browser does not.

## Who we do not defend against

- **Code running as you while your vault is open.** Your device must read your
  messages, so anything running as you can too.
- **A member you let in.** They can screenshot and republish what they see.
- **A compromised client build.** Installers are unsigned and builds are not
  reproducible yet. The web build is as trustworthy as the server that serves
  it, on every load.
- **An operator who ends the accounts of the server.** The server can announce a
  cutoff date (`accountsResetAtMinute`), and each app then deletes, without asking,
  an account older than it from the device: keys, history and all. It exists for a
  server that starts over. An operator who abuses it reads nothing, but destroys
  accounts and history on every device that connects. The way back is the account
  file saved beforehand. The apps keep no copy aside.
- **A global passive adversary.** We pad and round timestamps but send no cover
  traffic, so timing correlation can still show that two people talk.

## What is protected

1. **Content.** Messages, posts, reactions, replies, profiles, room names,
   attachments and call media are end-to-end encrypted. The server forwards
   ciphertext it cannot open.
2. **One MLS group per channel** (`ts-mls`). A seat in one channel is no key to
   another.
3. **Forward secrecy and post-compromise security** for keys in transit. A
   removed member reads nothing from the next epoch on.
4. **Post-quantum key exchange**: every MLS group uses the hybrid X-Wing suite
   `MLS_256_XWING_CHACHA20POLY1305_SHA512_Ed25519` (`packages/crypto/src/suite.ts`),
   X25519 combined with ML-KEM-768. Since 1.4.12 it is the only suite a client offers.
5. **Opaque channel addresses.** The database does not name who talks to whom or
   what a room is called.
6. **No identity data.** An account is a hash of a key. No name, email, phone or
   password hash on the server.
7. **The server cannot invent a device or a member.** Every client checks the
   chain from account key to device key itself.
8. **Signed authorship.** Content one member repeats for another cannot be
   altered, moved to another channel, or used to leak history from before a
   seat.
9. **Call media stays encrypted through the SFU** (SFrame).
10. **The local vault** is sealed by a passphrase through Argon2id. There is no
    recovery, so nothing on the server can unlock it.
11. **Retention is the operator's dial:** 30 days by default, 0 supported.

## What is end-to-end encrypted (from 1.4.0)

Everything is end-to-end encrypted, in every community, new or old, with one
exception: the **text rooms of the official public Orwell community** (the
server's common room, when the operator turns on the public room). Their text
is in clear to the running server. In that same community, the voice rooms
(small MLS groups), the rooms given to roles (private rooms, their own MLS
groups), and everything people say elsewhere (direct conversations, other
communities, the account channel, profiles, calls) stay end-to-end encrypted.
A profile never goes to the public room. Visibility is a separate question:
in a community, every room is seen by its members unless it is made private,
and an open room is still encrypted, in the community's group.

## What the server sees

Meant to be exhaustive against `apps/server/src/db.ts`. A change that adds to it
adds a line here.

| The server learns | Why | Mitigation |
|---|---|---|
| An opaque account id and its Ed25519 public key | Logins must be verified | A hash of a key, linked to no person and to nothing on other servers |
| A key per device, its first-login minute, and so the device count (max four, `APARELHOS_POR_CONTA`) | Key packages belong to devices | From 1.4.0 also the day each device last logged in (`devices.last_seen_day`, day only), so a fifth device can replace the least recently used. Which device is online when is visible live |
| Each account's signed device manifest | Inviters must know which devices to admit | The server cannot forge it, but can serve an old one. See "Accounts and devices" |
| That an account was deleted, and the day (`account_deletions`, from 1.4.20) | "Delete the account" sends `account.delete`, so the server can forget the account too | 30 days later an hourly sweep removes the account's rows: key, creation minute, devices, manifest, key packages, push subscriptions, seats and its own vault. A login from any device before that cancels it. **What stays:** the keys of revoked devices, so a stolen device cannot bring the account back; who first claimed a channel, while the channel holds anything; a ban from the public room (the address, who banned it and when), because it is an act of the room; and the whole account while it is suspended. From 1.4.21 the sweep also removes the account from the public room's member list and its devices' message counters there. An app older than 1.4.20 does not send this, and its account stays |
| Which device each waiting key package belongs to | Inviters ask for one per device | Inviters check bundles against the signed manifest. Leaving a device out is delay, not exclusion. From 1.4.20 a package goes within an hour of being served, and the free ones of a device go after 90 days without a login |
| Which opaque addresses each account subscribes to, and who first claimed each (`channel_claims`) | Offline delivery needs a queue | Addresses cannot be inverted. Co-membership stays visible, and a two-subscriber channel is very likely a direct conversation |
| Ciphertext and its size | It stores and forwards it | Every message is padded to at least 512 bytes. Short messages look alike; longer ones show their size |
| That an account sent to a channel, to the minute | It assigns sequence numbers | Kept as long as events. Live, the gateway sees who sends where |
| Commits per channel (`channel_epochs`) | One commit per epoch | A count from the clear MLS header. Retention keeps it on purpose; `scripts/limpar-servidor.mjs` wipes it |
| Registration invite codes, as hashes (`registration_invites`, from 1.3.25, only with `ENCLAVE_REGISTO=convite`): uses allowed and spent, creation and expiry | New accounts get in only with a code (`scripts/convites-de-registo.mjs`), checked and spent at first login | No column links a code to the account that used it. The running server sees the code once, at that login; a single-use code and the minute an account was created let the operator who handed it out guess which account it became. The code is printed once and never stored; 80 random bits. On loopback only, the server also counts accounts created in the last hour and 24 hours (`/_interno/registo`), numbers `accounts.created_minute` already held. If your reverse proxy runs on the same host as the server, do not forward `/_interno/` |
| Seat repairs as counts (from 1.3.25): requests carried, requests nobody heard, Welcomes that answered one, claims that found no key package, `keypackage.low` sent, commits refused as stale | The operator must see that seats fail | Memory only, per minute for 24 hours, gone at restart. No address, channel or device in the counts or in the log line a failed claim writes. Answered on loopback only (`/_interno/canais`) |
| Which peer servers a channel reaches | Federation must route | Never the membership list |
| Short-code pairing boxes (from 1.3.26): the nameplate (the first two of the code's six characters), the box id, which account joined it and when, the size and timing of the CPace messages; per account and per connection, its code attempts in the last ten minutes | The device with the account finds the new device's box by what the person types, and only the server can stop an online guesser | Memory only. The other four characters (19.8 bits) and the CPace key never reach the server, and the box gives nothing to test a code offline. A nameplate joins once, a code lives five minutes, an account may type five codes in ten minutes. No IP and no device identifier. See "Pairing with a short code" |
| The abuse brake for new accounts (from 1.3.26): proof-of-work challenges given and spent; per network (IPv4 /24, IPv6 /56) the instants of new accounts in 24 hours, under `HMAC(salt of the UTC day, prefix)`; per account in its first 72 hours its common-room bucket, the accounts it claimed key packages for and its new channels; common-room joins of the last hour; who made each invite (at most 50 000) | A new account costs a few seconds of work, one network cannot make many accounts an hour, a new account cannot flood the common room | Memory only, never in a log, gone at restart. The address is used once to compute the network key and is not kept; the salt is random and never leaves memory. On disk: a `comunidade` bit in `channel_claims` for channels made with "Create channel", and `rooms_created` (channel, opaque room id, creator, time) from `room.claim`, so the server learns how many rooms a channel has and who created them, never their names or content. These caps count what an honest app declares: a modified client that does not declare goes past them. During its first 24 hours an account's `account.age.result` tells channel mates when that ends, to the hour (`novaAte`) |
| Pairing boxes, ephemeral signals, vault entries | See their sections | Memory only, or no author on disk |
| Invite records, including short codes in the clear | It manages invites | See "Invites" |
| The app version (`hello.versao`) | Minimum version check | Never written down |
| Web Push subscriptions, per device that turned on "Notifications when the app is closed" (`push_subscriptions`): the push service endpoint (so which service), the two encryption keys, the device language, the account's direct conversations (`privados`, from 1.3.39: the only channels that may wake the device), the whole channels that device muted, the end of its pause or Busy, expiry, last renewal, and the last push with the count for the day | To wake a closed app the server must know where to knock, and must not knock for a muted channel or a paused device | Opt-in per device, off by default, and off on the server unless `ENCLAVE_PUSH=on`. The push carries only the language, encrypted for that device (RFC 8291) and padded to one size. Rows go on revocation, on a 404 or 410 from the push service, at expiry, and after 90 days without renewal. The `privados` list (1.3.39) confirms which channels are direct conversations, which the server could only guess before. See "Web Push" |
| IP addresses and connection times; in calls, who is with whom and who speaks | It is a server; the SFU forwards packets | Not logged by default. See "Calls" |
| **A diagnostic log, when the person sends one** ("Send log" in Help and diagnostics; `POST /_enclave/relato`, `apps/server/src/relato.ts`): the app's event log for that session, the account address, the app version and the second it arrived, in `<data>/relatos/<day>-<address>.txt`, outside `enclave.sqlite` | The operator reads it when the person describes a problem; it saves pasting the log by hand | Sent only on a click, never on its own. The log holds events, not messages and not text the person wrote, and is capped at 64 kB, 10 per hour per address and 30 per hour per IP. **From the 1.3.15 server on, the request is signed** by a device of the account (the signed request below, the same as the report routes), the account must have logged in here, and a revoked device is refused: the address on the file is proven, not claimed. Before that the route was open and the address was what the caller declared. The IP is counted in memory for the cap and never written. Each file is **deleted after 30 days** (`RELATO_DIAS`), by a sweep every six hours |
| **A bug report, when the person sends one** ("Report a bug"; `POST /_enclave/bug`, `apps/server/src/bugs.ts`): the description, the technical details the form shows (app version, platform, system and browser names, language, up to 20 error codes, connection and sync state) and the time it arrived, in `<data>/bugs/<number>.json`, outside `enclave.sqlite`. The account address only when the person ticks "Let us contact you" | The operator reads it to fix the bug, and writes back only when asked to | Sent on a click, or as the automatic crash signal in the next row. The schema is strict (`packages/protocol/src/bugs.ts`): short capped fields and no free list, so message content, channel names, other addresses and keys have nowhere to ride. With technical details on, the description ends with the session log as the form shows it, built from a closed list (`packages/ui/src/lib/reportLog.ts`): times, event kinds and codes, the number of channels, and the name, frames and components of errors, never the free text of a log line. A signed request, like the diagnostic log; without "Let us contact you" the address is used to count and then forgotten. Caps: 16 kB per report, 5 per day per account, 20 per day per IP (counted in memory, never written), 2 000 files in the folder. Each report is **deleted after 90 days** (`BUGS_DIAS`) |
| The automatic crash signal (from 1.3.30; the same route and folder as a bug report, "Let us contact you" off): the app version, which kind of failure (crash card, page ended without a clean exit, or automatic reload with its reason from a fixed list), the device class (`phone`, `desktop` or `app`), the step the app was in, whether the page was on screen, the error name and boundary, up to six minified frames and four component names, counts (channels, entries in memory, profile sends, failed storage reads), `vaultMB` and the last startup step (`step`, from 1.3.33), the React error code (`reactCode`, from 1.3.35), and the time it arrived. No address | A crash on a phone leaves no card and no report, so without a signal the operator does not know it happened | A closed list (`packages/ui/src/lib/crashSignal.ts`): every field is rebuilt from fixed values, strict patterns and whole numbers; the error message goes only as a phrase from a fixed list (`ENGINE_PHRASES`). The user agent never leaves the device. Only with the vault open and the session online; at most three a day per device and one a day per crash. On by default; Help shows the last signal word for word and has the switch. Deleted after 90 days. It tells that some device of some account crashed, its channel and entry counts, and the rough size of its vault. See "The automatic crash signal" |
| Empty key-package claims, in memory only (from 1.3.31): per empty answer, the claiming account, the target, the bundle flag, the devices named and when; per account, its last key-package publish; per connection, its last top-up nudge. Two counts on loopback (`/_interno/canais`): connected devices at 0 packages for over two minutes, and nudges not answered within 60 seconds | The same empty claims came back on every pass, each a store read and a nudge | Who asks for whom, which the server sees at every claim anyway, kept for 10 minutes (at most 10 000 entries) instead of none. A restart forgets it. The loopback counts are numbers only. See "Empty key-package claims" |
| **The public common room, when the operator turns it on** (from 1.4.0, `ENCLAVE_SALA_PUBLICA=on`; `public_*` tables): every event of its text rooms in clear to the running server (text, author, device key, time, reactions, edits, rooms, roles, assignments), its members and bans | It keeps that one room | Each event signed by the author's device; sealed at rest with a server key that is not in the database (the nightly backup carries it in a separate file). Profiles never go there. See "The public common room" |

**Outside the text rooms of the public common room, it never has:** message text, the author of a stored message, display names,
avatars, topics, reactions, mentions, read receipts, typing, attachment names or
bytes, voice or video, or a password hash. **In those text rooms (from 1.4.0, when the operator turns the room on) it has
the text, the author of each event, reactions, replies, mentions, edits and
typing**: they are not end-to-end encrypted. Still no display names or avatars,
no voice or video media, nothing of the rooms given to roles, no password.

**One exception, handed over, not taken: abuse reports.** A reporter's device
decrypts the reported messages and sends them in the clear to
`<data>/denuncias/`, outside the database. See "Abuse reports".

## Channel addresses

From 1.0 every channel id is `!<40 base32 characters>:<server>` (200 bits), and
the shape says nothing about the channel (`packages/protocol/src/ids.ts`). A
direct conversation is a hash of `X25519(A, B)`, which both sides compute and
the server, holding only public keys, cannot. A feed is a hash of a secret the
owner shares inside the encrypted profile, so only friends and co-members can
find it; there is no public feed. A room is 25 random bytes, its name inside the
encrypted state. The account channel is a hash of the account private key. The
common room keeps the address the server announces.

**Opaque addresses protect against the disk, not a live operator.** A stolen
backup or a court order on the database no longer yields a social graph. An
operator watching the running gateway still sees which account writes in which
channel, and when. Closing that needs sealed sender or private information
retrieval; neither is built. Sender anonymity therefore holds against everyone
except the sender's own homeserver.

**History: the channel id was not opaque up to 0.9.x.** Ids were `!dm-<a>.<b>`,
`!feed-<owner>` and `!<room name>`, so any database or backup from that era
names who talked to and followed whom, and retention 0 did not help, because the
pairs live in `subscriptions`. Keep such copies as sensitive or destroy them.
The 1.0 server refuses the old shapes.

**A leaked address is a ticket to metadata.** Addresses cannot be guessed but
can leak (a seized device, a log, a screenshot). Whoever holds one can found
that channel first if it does not exist yet. For an existing channel the address
alone gets nobody in, but a dishonest server can serve its traffic to anyone:
timing and volume, never content. A leaked feed address shows the owner's
posting rhythm for the life of the account. Keeping addresses out of logs is the
clients' job.

## Accounts and devices

**An account id is 80 bits of hash, and that is a security parameter.** The
first 80 bits of SHA-256 over the account key, written as four words
(`ACCOUNT_ID_WORDS`; `names.ts` is a bijection, so the words are those bits).
There is no PKI: a credential is accepted when its address is the hash of its
key, so a second preimage could speak as another member and inherit roles stored
by address. At 10^8 keys per second per GPU, 80 bits costs about 3.8x10^8
GPU-years (60 bits would be about 365). The server binds address to key at first
login, and safety numbers compare whole keys, so what remains is credentials
presented directly: the common room, invite joins and federation. There is no
shorter nickname layer on purpose: a short name is cheap to grind.

**The device manifest can be rolled back.** Each account signs a list of its
device keys with an increasing version (`packages/protocol/src/manifest.ts`).
The server cannot alter it but can keep serving an old one, for example from
before a revocation. Clients remember the highest version seen per address (up
to 512 addresses, in the vault) and refuse lower ones. A client that never met
the account, or whose memory an older build dropped, could accept a revoked
device. Inviters admit only devices in the manifest they verified, and the
in-group `device.revoke` message is the other half of the defence.

**Revocation cuts reading from the next epoch.** Only a device in the account's
current manifest, and not revoked, can change the manifest and revoke
(`packages/client-core/src/revogacao.ts`). The server then refuses
that device's login and key packages and never lets a manifest add it back, and
its leaf is removed from every channel. What it already had, it keeps. Online,
it is told `device-revoked` and erases its remembered session.

**Pairing.** The device with the account key shows a 32-byte secret as a QR code
and as a link fragment. Both devices meet in a server box named by a hash of the
secret and exchange keys encrypted under a key derived from it.

- **The QR authenticates nothing.** Whoever photographs it can take the phone's
  place. The defence is six words over the box id and both device keys
  (`palavrasDoSas`); a third connection burns the box. **Nothing is signed or
  published until a person confirms the words match on both screens.** A server
  in the middle never has the secret.
- **The paired phone holds the account key (since 1.3.16).** Pairing sends the
  account's private key inside the encrypted box, after the words are confirmed
  (`emparelhar.ts`); phones paired earlier get it over the account channel
  (`chaveDaConta.ts`). Every device of the account is equal: each can certify a
  device and sign a manifest.
- **A removed phone stays out (N-01).** For an account with a manifest, only a
  device in it, and not revoked, logs in (`Gateway.#finishAuth`); a login with
  the account key alone is refused. The tests are
  `apps/server/src/n01-*.test.ts`. The one exception is pairing: a device outside
  the manifest gets two minutes, only while an active device of the account has
  a pairing box open, and only once per device key. In that window it has no
  seat, no Welcome and cannot publish a manifest.
- **What a removed phone keeps:** what it already received, and the account
  key, with what the key derives (the addresses of the direct conversations).
  It cannot log in, fetch, send or publish through this server.
- **A stolen phone that has not been removed has full authority**, including
  removing the computer. The defence is to remove it early (Settings ›
  Devices). There is no rotation of the account key.
- **Pairing with a short code (from 1.3.26).** The new device shows a code
  such as "K7P · 4QM" and a QR; the device with the account types it in
  Settings › Join a device. A typed code is not used as a key: both devices run
  CPace (draft-irtf-cfrg-cpace-21, CPACE-RISTR255-SHA512, with key
  confirmation) with the code as the password, and the box key is HKDF over the
  CPace output (`pairCode.ts`, `cpace.ts`). Six characters from 31 symbols are
  29.7 bits, but the first two are the nameplate the server sees, so the secret
  is **19.8 bits**. Nothing in the box lets anyone test a code offline. A
  nameplate joins once and the first wrong tag closes the box, so each code gets
  one guess; an account may type five codes per ten minutes, under one chance in
  1,280 a day even if every try met an open code. A stranger who guesses is the
  side with an account, so the new device would join the stranger's account,
  with words the person's real device never shows. A server in the middle must
  win CPace against an honest device, one 19.8-bit guess per pairing the person
  starts, and the six words hash the CPace transcript, so a server that won both
  runs still shows different words on the two screens. A QR for another server
  is refused (Error 775).
- **A new device reads from the commit that seated it**, and from 1.3.26 also
  the channel's past that other members hand it (see "The channel's past, from
  other members").

**The session can be remembered.** The person can keep the vault key (the
Argon2id output, never the passphrase) on the device. The box is on by default.
Desktop: `sessao.enc` wrapped by `safeStorage`. Web: wrapped by a
non-extractable `CryptoKey` in IndexedDB, which page scripts can use but not
read, and a copied browser profile opens the account (the protection class of a
web chat token). Anyone using the device unlocked gets in, and the session does
not expire on idle. The passphrase is never stored, the vault stays sealed by
it, exports never carry the key, and import, pairing, deletion and "Sign out"
erase the record. Safari on iPhone may wipe storage after seven days unused, so
the app asks for persistent storage. Without remembering, the web build keeps
the key per tab in `sessionStorage` (`apps/web/src/bridge.ts`). Since 1.4.17
that copy is wrapped by a browser key that cannot be exported: "Sign out" erases
the wrapping key, and a tab restored more than a minute after its page went away
asks for the passphrase. A reload still opens.

**Where the passphrase can rest.** The unlock screen is a real password form, so
the OS password manager may save it, behind the device unlock. The app asks; it
does not decide. The web build also passes it to a key-derivation Worker that is
terminated after each call (`apps/web/src/kdf.ts`).

**Several accounts on one device keep their names in clear:** a small list with
an opaque id and display name each (`contas.json`, or `orwell.contas` in
`localStorage`). The vaults stay sealed. From 1.3.26 the sign-in screen says
"Hello, <name>", so the display name of every account on the device is kept
outside its vault (`enclave.accountNames`), even with a single account. Only the
display name; it goes when the account leaves the device.

**Whoever holds a device unlocked can change the account password of every
device (from 1.3.26, accepted risk).** "I forgot the current password" (Settings
› Account and security) changes it without the current one: the open vault is
the proof. On the desktop with Touch ID (macOS) the system asks first, and a
refusal stops the change (Error 143). The web, Windows and Linux have no such
check, so a person with the device unlocked, for example through a remembered
session, can change the password on every device. This keeps a person who
forgot the password able to add a device. Account files saved before keep
opening with the password of their day.

**An import that did not finish leaves a seed on the device (from 1.3.26).** So
that a failed try never takes a second seat, the first try stores a random
32-byte seed per account address outside every vault
(`enclave.pendingImportKeys`, `pending-import-keys.json` on the desktop). The
new device key is HKDF-SHA256(account private key, seed): the seed alone gives
no key. The address is readable there without a password until the import goes
in; then the entry goes. At most 16 entries.

## Web Push

With "Notifications when the app is closed: private messages and calls" on, a
device with no socket open gets an empty push when a message or a call ring
arrives in one of its account's **direct conversations**, never for a community
channel (from 1.3.39). The phone shows "Orwell: New private message or call",
and nothing more. Push is off
unless the operator sets `ENCLAVE_PUSH=on`; off, there is no capability, no key
and no table growth, and Apple and Google stay out of the path.

- **What the push carries.** Only the device language, encrypted for that
  device with RFC 8291 (`apps/server/src/push-cifra.ts`, held against the RFC
  vectors) and padded to 64 bytes. No channel, no sender, no text, no count.
- **What the push service sees** (Apple, Google, Mozilla, Microsoft): that the
  device has this web app, the homeserver's IP, the instant and fixed size of
  each push, the server's VAPID key and contact, and a constant `Topic`. Never
  the content, the channel or the sender. **The rhythm is what is left:** in a
  direct conversation, counting pushes is knowing when two people talk. One
  push per device every two minutes, and 200 per day, lowers the resolution; it
  does not remove it. From 1.3.39 only direct conversations are pushed, so
  this rhythm is always the rhythm of a direct conversation.
- **How the server knows which channels are direct (from 1.3.39).** To the
  server every channel is an opaque id; the type lives in the vault. So each
  `push.subscribe` carries `privados`, the ids of the account's direct
  conversations (sorted, at most 1024), sent again on every connect and when one
  is added or left. The server wakes a device only for a channel on its list,
  and never for a channel whose claim says it is a community
  (`channel_claims.comunidade`). A subscription without the list (an older app)
  wakes nothing. A modified client can list any channel it is in; it can only
  wake its own devices with it. The list is the one new fact: a channel with two
  subscribers was very likely a direct conversation before; now the list
  confirms it, for the accounts that turn the notice on.
- **Calls.** The ring is the first `voice.join` of a call, a stored event like
  a message, so it wakes the phone by the same path. Live-only call beats
  (`channel.sinal`) never wake anyone. From 1.4.20 the app marks the other stored
  call frames of a direct conversation as `quiet`, and the server wakes nobody for
  them; before, each stored beat woke the closed devices again. **What the server
  learns in addition:** that such an event belongs to a call and is not a message,
  which its rhythm already said. The mark is not stored and is not carried in
  federation: a peer server still wakes for each beat.
- **What the homeserver learns in addition** is the `push_subscriptions` row
  above. A muted room and a mention in a muted channel cannot be honoured: both
  are inside the ciphertext. The settings say so.
- **Who gets a push.** A device with an open, authenticated socket gets the
  message over it; the account's other devices get a push. The sender's account
  never does. The server POSTs only to `https` on port 443 of a host on the push
  service list (`ENCLAVE_PUSH_SERVICOS` extends it), through the same name guard
  as link previews.
- **A page asleep with its socket open (1.4.8).** iOS keeps the socket of a
  locked phone, and Chrome answers the control pings of a frozen tab by itself.
  The socket was live, so the server sent no push, and the sleeping page showed
  nothing. Now a device with a push subscription says `push.away` when its page
  goes to sleep and again when it wakes; an asleep connection does not hold the
  push back. **What the server learns in addition:** for those devices only, the
  moments the page sleeps and wakes, about when the screen locks or the app goes
  to the background. Nothing is stored: the flag lives on the connection.
- **An iPhone app in the background (1.4.10).** An iPhone app on the Home
  Screen also says `push.away` when it is hidden (`visibilitychange`), not only
  on `pagehide`: iOS does not always send `pagehide` on the way to the Home
  Screen or to another app, and the app is suspended within seconds with its
  socket kept. Not with a call open, and not on other systems. The server learns
  the same thing as above, a little more often on an iPhone.
- **What the operator log shows (1.4.10).** Once a minute, when something
  changed, the server writes one `enclave: push:` line: the number of
  subscriptions per push service host, and the answers of each push service in
  that minute by HTTP code, with the last refusal's short reason as the service
  gives it (for example `410 Unregistered`, `403 BadJwtToken`). Hosts and
  numbers only: no endpoint path (it names one device), no account, no channel.
- **The VAPID key** (`push.key.json`, mode 0600, next to `server.key.json`) only
  identifies the server to the push services. It reads nothing. It is created
  on the first start with push on, in the data volume, and belongs in the
  backups: with a new key the push services refuse the old subscriptions until
  each device opens the app again.
- **The desktop app has no push.** Closing the window hides it in the tray with
  the socket alive.

## Ephemeral channel signals

`channel.sinal` carries a sync summary or a request for missing items. The
server sees the channel, the sending account, the time, the size (padded by the
client) and how many connections received it. The content is encrypted with a
key exported from the MLS epoch, and the sending device is inside it. Signals
are never written, queued, backfilled or federated. The server counts only
per-minute totals for the whole process, in memory (`Gateway.metricasDoSinal`).
What they add is sync rhythm, which follows connects and joins the server
already sees; one elected member sends the periodic summary. Ceilings are in
`TECTOS_DO_SINAL` (`apps/server/src/config.ts`). A removed member can still send
signals, but receivers drop them: it has no key for the current epoch.

**A signal with `para` (from 1.3.26, `sinal-para`)** names the one device it is
for. The server delivers it only to that device's connections and drops it when
none is connected. The channel's past served by members (D2) sets it and,
since 1.4.20, so does the sync between accounts, in a request and in its answer.
So, for those exchanges, the server learns which device talks to which, where
before it saw one connection send to all. The summary that opens a comparison
still goes to everyone.

**Two more kinds (from 1.3.34)**, with the same key, signature, padding and
ceilings. The voice beat (`vz`): every second 50 s beat of a person in a voice
room goes as a signal instead of a stored `voice.join`, so the server stores
half as many beats and learns nothing new about who is in a call. The join
cascade claim (`ar`): when a member joins a common room, the admin device whose
turn comes claims the job and listens 1.5 s, so only one sends the room state;
the server sees one small signal per admin device whose turn came, after a join
it already saw, and fewer duplicate state frames. Older clients drop both.

## Encrypted vault on the server

The server side of an encrypted state store (`cofre.*`) exists: channel state
(rooms, roles, profiles) and account state, so a newcomer can read it with
nobody online. Never conversation. From 1.3.44 clients use it for the state of
community channels (see "The channel cofre in use" below); account state does
not use it yet.

- **Stored:** scope (`canal:` or `conta:` plus address), an opaque HMAC key,
  version, ciphertext, tombstone flag, minute of write. **No author column**;
  the writer is seen live for rate limiting only, so a live observer learns who
  writes.
- **Leaks to whoever holds the disk:** entry counts per channel (roughly rooms,
  roles and members, so small and large communities differ), sizes in 1 KiB
  buckets, and when and how often each entry changed.
- **Weakness:** a removed member keeps its subscription and can fill the scope
  with junk up to the ceiling, blocking honest writes. Tying writes to the
  current epoch is planned, not built.
- **A malicious server** can withhold, roll back, delete or reorder: versions
  are not signed. Clients verify authorship inside entries, resolve conflicts by
  the inner timestamp, and remember the highest version seen. Worst case: delay
  or incomplete state.
- **Ceilings** (`TECTOS_DO_COFRE`): 64 KiB per entry, 4096 entries, 16 MiB per
  channel, 2 MiB per account, 120 writes and 60 reads per minute. Not federated.
  Entries live until rewritten or swept (`ENCLAVE_COFRE_GC_DIAS`, 90 days by
  default since 1.3.25; `0` turns the sweep off).

## Content sync between accounts

Members converge by repeating to each other what they hold.

**Signed authorship.** Reportable events carry `autoria`, a device-key Ed25519
signature over a domain label, the channel, the author's address and the
canonical payload (`packages/protocol/src/autoria.ts`), checked against the
author's leaf or chain and manifest. It proves that this device wrote exactly
this for exactly this channel. It does not prove when, the order (`seq` is the
relayer's word and only ever used to refuse), that the author still agrees, or
who was first. **The price: content copied out of a group proves on its own who
wrote it.** Orwell was never deniable, since MLS signs every message, but that
proof needed the group context; `autoria` is portable. It covers messages too.

**What the server sees.** Repeated items travel as ordinary MLS messages,
indistinguishable from a typing signal, but larger, and shortly after a join or
reconnect (a full snapshot of a mid-sized channel is about 0.6 MB). Disk use per
channel is counted in memory without ids. Sends above 600 per account per minute
are refused with `rate-limited`.

**A dishonest relayer can** withhold (others are asked after 15 seconds, so this
is delay while one honest holder is online), misplace an item through `seq`
(no access gained), or replay a signal within an epoch (extra work within
ceilings). **It cannot** alter an item, give history from before the receiver's
seat in a report (that past has its own path, below), revive a deleted item,
replace what the receiver holds, or bypass a block. Since 1.4.20 one account gets
at most half of a device's daily reports in a channel, so repeating a request no
longer spends the day of everyone else.

**Restricted rooms are an interface rule, not a secret.** A member who answers
leaves out the items of rooms in a category restricted to roles the asker does
not hold, by what that member knows. Every MLS member of the channel already
receives every room's live messages, so a dishonest member can send a
restricted room's items to anyone. Real separation is a separate channel.

**Revoked devices.** Items signed by a revoked device are refused whatever date
they claim. **Open edge:** if the author's account was deleted and its manifest
no longer exists, a device revoked without the manifest saying so passes.

**Accepted risk: wall tombstones.** A dishonest member we elected can mark a real
message tombstone as "of the wall". The receiver keeps a divergence that never
closes and learns that tombstone's metadata (id, author, date, never content)
from before its seat.

**The founding has no arbiter.** If two members signed a `room.created` for one
channel, devices can disagree on who the founder is, and so on who holds founder
powers. The server knows who claimed the channel and does not decide.

**Attachments on request.** Late joiners get metadata and the signed hash `m`.
Bytes come when opened, from one elected member, within 4 MiB per minute and
16 MiB per channel per day, checked against `m` so they cannot be swapped. A
relayer can claim to have them and send nothing; the requester tries three
members. The server sees a larger event, not which file.

## The channel's past, from other members (D2, from 1.3.26)

An account that joins a channel now reads what was said before it joined,
except rooms in a category restricted to roles it does not hold. The server and
MLS did not change: the server keeps thirty days, MLS keeps forward secrecy.
What moved is a promise of the client: a member's device hands the past to the
newcomer (`packages/client-core/src/historico/membros.ts`).

- **The path.** `channel.sinal` of the channel, not stored, not federated, inside
  the channel's signal key and a second key only the two devices hold
  (ephemeral X25519 on both sides). Every signal is signed by the sending device,
  checked against that account's leaf in the tree, and addressed to one device
  (`para`), so the other members do not receive it.
- **How much.** The newest 100 lines per channel on joining
  (`HISTORY_PAGE_LINES`); older pages of 100 when the person presses "Load
  older". The rhythm tells the server, by timing, that someone reads back in a
  channel, never what.
- **A dishonest member can** withhold or send less (the newcomer asks up to
  three members per round in a fresh order, and a bucket closes only when its
  own hash matches; withholding is delay while one honest member with the past
  is online, loss with none), leave out a tombstone or an edit until an honest
  member answers, reorder inside the past by the unsigned `seq` (never after the
  seat, which comes from the server), and learn which buckets of 256 `seq` the
  newcomer asked for.
- **It cannot** invent or change an item (each is checked like a report:
  device signature, chain, manifest, revocation, block filter), bring in an
  author that was never in the channel (at most eight authors outside the tree
  per page), bring back a deleted item, or replace what the newcomer holds.
- **A leaked invite now costs the past too:** whoever is let in reads everything
  honest members still hold outside restricted categories. The defence is the
  same: invites that expire, few uses, a member who admits.
- **Removed members and revoked devices.** Only a leaf in the current tree is
  answered and believed; an item signed by a revoked device is refused.
- **Budget.** The same budget as anti-entropy, behind it; a member serves at most
  four newcomers at once and twelve pages per minute to each.
- With an older server the client leaves `para` off and the server broadcasts,
  so the channel's members see which member served which newcomer.

## Abuse reports

Code: `apps/server/src/denuncia.ts`, `denuncia-prova.ts`, `pedido-assinado.ts`,
`packages/client-core/src/denuncia-construir.ts`. A report goes to the server in
the clear for a person to read, and optionally as a sealed copy to the channel's
founder, through the server, which cannot open it.

- **The server learns** the reporter's address (from the signed request, so the
  decision can reach them), time, reason, note, reported person, channel and
  room, up to 16 items with authors, text and `autoria`, an optional contact, and
  the app version. Files live in `<data>/denuncias/` (mode `0700`) until 90 days
  after closing (`ENCLAVE_DENUNCIAS_DIAS`), longer during a suspension or review.
  The suspension notice and the review requests go 90 days after the case is over
  (1.4.20); a suspension with no end date keeps its notice and its reports for as
  long as it is in force.
- **In the backups, from 1.4.20 on.** Each night has an archive of this folder and
  of `<data>/relatos/`, separate from the database, readable by the operator only,
  kept 7 nights, and Sundays for 4 weeks. So a report can exist in a copy for up to
  28 days after the server deleted it. Bug reports (`<data>/bugs/`) and the
  encrypted files between devices (`<data>/blobs/`) are in no nightly backup.
- **The founder learns** the same content with only the UTC day, without the
  reporter's address, device, version or contact, and without the reporter's
  own messages or sequence gaps. They still learn that someone reported, which in
  a small channel may reveal who. The sheet says so before sending.
- **No founder copy** for direct conversations, the common room, a founder who
  is the reported person or has left, or a reporter not subscribed. The response
  looks the same. The reporter's client checks the founder key the server gives
  against the founder's address and leaf, so the server cannot swap it.
- **The seal** (`packages/crypto/src/selo.ts`): ephemeral X25519, HKDF-SHA256,
  XChaCha20-Poly1305, no sender. Only a device with the account key opens it,
  then shares it with its sibling devices over the account channel. Delivery is
  delayed by a random 1 to 6 hours (`ENCLAVE_DENUNCIA_ATRASO_HORAS`) so it
  cannot be matched to who was online.
- **Proof.** The server checks each item's signature and chain with no group
  key. "Verified" means the item verifies, its author is the reported person and
  it matches the target. Anything else is marked `nao-verificada`, never refused.
- **The server strips attachments itself**, keeping only name, type and size, so
  reported abuse material never lands on its disk.
- **Suspension** is only ever done by a person (`scripts/denuncias.mjs`), never by
  a count. It blocks every frame but `ping`, new logins and key packages, is
  reversible, and shows the person the reason and how to ask for review.
- **Signed HTTP requests** (so a suspended account can still read its notice):
  address, device key, time, nonce, route and body, 15-minute window, per-hour
  caps (5 reports per address, 20 per IP). Replies are uniform: `200 {}` after a
  random delay whether or not the person exists or a copy was made.
- **The diagnostic log route** (`/_enclave/relato`) takes the same signed
  request from the 1.3.15 server on, with its own caps (10 per hour per
  address, 30 per IP) and the same nonce store. A body that is not a log is
  refused before the cap, so it spends no slot. An older app sends the log
  unsigned and gets `401`, which it shows as "the server did not take the log".
- **Alerts.** The server sends none. It writes `denuncias/fila.json` with counts,
  reasons and dates, never content, for the operator's tooling.

**Known limits:** a captured request can be replayed once within 15 minutes of a
restart (nonces are in memory); the 200,000-entry nonce map can be filled by
many accounts, locking report routes for up to 30 minutes; a malicious reporter
controls the text and attachment names in the sealed copy (unverified items say
so); only the first device of the reporter's account to read the inbox stores
the decision; attachment `byteLength` is unsigned; an edited message is reported
as its signed original; two operators using the script at once can overwrite
each other; and a suspension stops an account, not a person.

## Invites

A link is `https://<homeserver>/app/convite#<channel>/<code>`, with a 24-byte
bearer code. A member's device admits, not the server.

- **The secret is in the fragment**, which browsers never send: the server and
  its logs see `GET /app/convite` only. Links with a path or query are refused
  (`parseInviteLink`). Previewers spend nothing.
- **A database copy cannot redeem.** The server keeps `sha256(code)` and
  `code_key`, a public key derived from the code; redeeming must be signed with
  the private half (`apps/server/src/resgate-por-prova.test.ts`).
- **Short links are the weak spot.** `invites.short_code` is stored in the clear,
  so whoever reads the table can resolve every short code to its channel. A slow
  hash is planned. The invite seal (names, fixed 552 bytes) is encrypted under a
  key from the code.
- **Redeeming is a request, not a seat.** The request goes to connected members
  and nothing about the redeemer is stored. A seat comes only from a Welcome sent
  by a seated member. The server cannot check that Welcome is real MLS, but such
  a member could leak the ciphertext anyway.
- **Ceilings** per minute: 12 per account, 30 per invite, 60 per channel, 600 per
  server; key packages capped at 8 KiB. `invite.list` and `invite.revoke` have
  none, but need a seat.
- **History.** The web build replaces the URL before anything else runs
  (`apps/web/src/convite-arranque.ts`). In practice history ends up clean, but no
  specification promises it. Not covered: the chat where the link was sent, and
  browser extensions.
- **In-app browsers** (Instagram, Facebook, TikTok) inject scripts that can read
  the fragment. Nothing in the app prevents that.
- **The pending invite sits in `sessionStorage`**, the same exposure as the
  session key, until accepted, declined or invalid.
- **A click never joins.** Joining reveals your address, so the app asks first.
- **The channel name in that dialog is unverified sender text.** A real invite
  to one channel can be labelled as another. Names are cleaned and capped, the
  dialog says who wrote them, and the app warns once if a different channel
  appears.
- **Only your own homeserver's links are redeemed**, so invites do not work
  across servers. The desktop app does not open https links; paste them.

The real bound is short expiry and a use limit (default: one day, one person). A
code admits to one channel and is not an account credential.

## Calls

Media is encrypted with SFrame (`packages/crypto/src/sframe.ts`) under keys from
the MLS exporter, on every engine. A client that cannot encrypt does not join
through the SFU.

- **The SFU terminates DTLS-SRTP, not the content** (`apps/server/src/media.ts`).
  It exists so joining a call does not show your IP to every participant, as a
  mesh does.
- **On a server with a media engine, no call goes peer to peer** (1.4.20). The path
  is chosen before the call listens to any signal and stays the same until the call
  ends. If the engine is down, the call fails and says so. Until 1.4.19 a signal
  that arrived while the microphone opened, or while the media was rebuilt, opened a
  direct connection to its sender, and so did every call made while the engine was
  down. Two cases still go peer to peer, and still show each participant the
  others' addresses: a server whose operator runs no media engine, and a client
  that cannot encrypt media (no SFrame path).
- **It sees** RTP headers, packet sizes and timing, the SFrame header (epoch,
  leaf index, counter), the VP8 payload descriptor (keyframe flag, picture ids),
  and whether a stream is microphone, camera or screen. **It never sees** codec
  bytes: the whole frame is encrypted. The counter of a new sender starts from the
  clock (1.4.20), so it also says when that device started to send with that key,
  which the stream itself already shows.
- **Who is in a call is what the server says plus what each member announces.**
  Until 1.4.19 the screen showed only the encrypted announcements: a member with a
  modified client could enter, announce nothing and receive the call unseen. From
  1.4.20 the server sends each app in the call the accounts it has in it
  (`sfu.scope.roster`), and an account with no announcement after 10 seconds appears
  as "listening, not announced". The server can still leave an account out of the
  list, and then nobody sees it. It cannot let in someone without a key: who has no
  seat in the channel receives only encrypted frames.
- **No SFrame nonce repeats for a key** (1.4.20). A sender counts only inside blocks
  whose end is already written to the vault, asks for the next one before the
  current one ends, and sends nothing when it has none. If a confirmed write is lost
  all the same (a power cut, an old copy of the vault), the clock puts the next
  sender after what the lost block held; only a clock that also went back defeats
  that. If the key changes and no counters can be reserved for the new one, the old
  sender is dropped at once: silence, not media under a key a removed member holds.
- **Who speaks is visible.** Silence sends about 2.5 packets per second instead
  of 50, so packet rate shows who talks and for how long. Voice, screen audio
  and music use constant bitrate (`cbr=1`), so packet sizes do not leak speech.
  **Limit:** in a mesh call with a 1.0.8 or older client, that client receives
  variable bitrate. Through the SFU this does not happen.
- **Call setup** is a recognisable burst of same-sized encrypted events.

## Links and YouTube

A YouTube link draws a card that is a plain link: a click opens a new tab (or
the system browser on desktop) with no referrer and no opener. Nothing is
embedded (`frame-src 'none'`). Reading a conversation makes zero requests to
Google, because the thumbnail travels inside the encrypted message
(`scripts/e2e-volume-youtube.mjs`).

Writing a link fetches its title and thumbnail automatically. On desktop the app
fetches it and the homeserver learns nothing. **On the web the homeserver
fetches it** (`apps/server/src/link-preview.ts`), **so it learns which videos an
account writes, and when, including ones never sent.** The code keeps no log,
but that is a property of the code, not a guarantee against an operator.

Since 1.4.16 this holds for every link, not only YouTube: any address written in
the chat box, or in the caption of a feed post, gets its card 700 ms after the
last key, once per address, with no button. **On the web the homeserver
therefore learns which pages an account writes, and when, including ones never
sent;** on desktop it learns nothing. The reader never talks to the site: the
card travels inside the encrypted message.

## The web build

**The Service Worker has no cache.** `apps/web/public/sw.js` exists only for
notifications: no `fetch` handler, no Cache API, no imports, no URLs, so it
cannot pin old code. Its `push` listener is held line by line by the test: it
reads the device language and shows one of two fixed sentences (`apps/web/src/pwa.test.ts`,
`scripts/verificar-pwa.mjs`). Its CSP blocks the network but not the Cache API;
the test does that. Deleting the file does not uninstall it: publish a worker
that unregisters itself instead.

**Notifications through it persist outside the vault** until dismissed. It is
used only where a normal notification fails (Chrome on Android). `tag` and
`data` carry only a random token. With "show content" on, the body names who
wrote and where. Pushes through Web Push carry no names or text; see "Web Push".

**iOS Lockdown Mode** disables Service Workers and IndexedDB (from WebKit source,
not yet seen on a device). If so, the web app does not work in that mode.

## Server integrity limits

**One commit per epoch trusts a header the server cannot verify.** To stop
groups splitting, the server accepts one commit per epoch, read from the clear
MLS header. A seated member can forge one with the exact epoch, after which
every real commit is refused: nobody can be added, removed or re-keyed, though
messages flow. The way out is the operator's:
`ORWELL_EPOCH=<n> scripts/destrancar-canal.mjs '<channel>'`, with the epoch from
a real member. It records nothing about who ran it. A real fix needs a protocol
change.

**Federation does not extend that rule:** two servers can each accept a
different commit and split the group. Federation has never run between two
servers in production.

**Federation replay protection** spends a nonce only after the signature checks,
atomically. Per-minute ceilings per origin and in total. Not covered: the CPU
cost of bad signatures, and a valid envelope replayed within two minutes, which
is refused but counts against its origin.

**One account per socket.** A second login on a signed-in socket closes it
(`already-authenticated`), so one account cannot inherit another's seats.

**Slow readers are cut** above 64 MiB queued (`Gateway.FILA_MAXIMA_BYTES`) and
catch up by backfill. From 1.3.35 a history page stops before the event that
would take it past 1 MiB of ciphertext (`Store.BYTES_POR_PAGINA`; one larger
event still goes alone) and says `more`.

**Byte budgets per account (from 1.3.35, in memory only).** A frame of 48 KiB
or more also spends one of 60 large sends per account per minute and its bytes
from 64 MiB per account per minute (from 1.3.38), and is refused past either.
From 1.4.20 commits and Welcomes of 48 KiB or more spend their own 64 MiB per
minute, none may pass 6 MiB, and an account stores at most
`Gateway.BYTES_PER_DAY` (2 GiB) a day of each class (256 MiB in its first 72
hours); past that, only frames of up to 4 KiB go through until the day ends. With
less than 1 GiB free on the disk (`ENCLAVE_DISK_MIN_FREE_MIB`), large frames and
new uploads are refused. The day counts are in memory, by account, never by channel.
History pages count their bytes per account per hour; past 1 GiB a page is
refused with `retryAfterMs` until the hour ends. Logins are counted in
ten-minute windows and never refused. Each budget writes at most one line per
account and window to stderr: the first 12 characters of the address, the count
and the elapsed seconds. It says an account downloaded a lot or reconnected
often, not which channels.

**A removed member keeps its subscription.** The server does not learn of
expulsions, by design. The removed member still receives ciphertext and can
send, but has no key for the new epoch.

## Common room

`ENCLAVE_COMMON_ROOM` names a room the server announces. Any account may ask to
join, a member's client answers automatically with no human asked, and
registration is open and free unless the operator set `ENCLAVE_REGISTO`.
**Anyone at all can be reading the common room
within seconds of deciding to.**

- Treat everything said there as public. Encryption protects it from the
  operator and the network, not from a stranger who asked in.
- Everyone is in it, so presence tells every member when every account connects.
  That is the account list `directory.list` refuses to give, by another door.
- Junk seats accumulate; nothing removes them.
- A member can make it unreadable: undecryptable frames trigger re-seating,
  which rekeys the group.

The gateway enforces the gap between asking and everything else (`#mayAsk`
against `#mayReach`, `apps/server/src/gateway.ts`): a non-admitted account cannot
read stored ciphertext, list invites, write, or see presence. Taking the room's
group info gives a two-minute seat that accepts only an external commit and
receives nothing. A garbage frame with a valid external-commit header can still
take the epoch, as above.

The client accepts a common room only on its own homeserver and only if it is a
room, not a direct conversation, feed or account channel. A server naming some
other private room it routes cannot be caught by the client alone.

## The media store on the device's disk (from 1.3.15)

From 1.3.15 images, files and post videos live outside the vault, in a media
store on each device (IndexedDB `enclave-media` on the web, `<account
folder>/media/` on the desktop). Each blob is encrypted with XChaCha20-Poly1305
under its own random key, and the key lives only in the vault. Someone who has
the disk but not the vault passphrase cannot read any content. What they **can**
see, which the vault of 1.3.14 kept inside its seal:

| Visible without the vault | Why | What it gives away |
|---|---|---|
| **The name of each blob is the SHA-256 of its plaintext** (base64url) | The store is content addressed: the same image is stored once, and the address is checked on arrival | **Confirmation of a known file.** Whoever has a file can hash it and look for that name: they learn whether that exact file is on this device. They learn nothing about files they do not already have |
| **The index**: each blob's size, class (original or thumbnail) and last use; the ceiling | The ceiling and the least-recently-used eviction run before the vault is open | How many media items there are, how big, which are thumbnails, and when each was last shown |
| **Pages of the archived conversation (from 1.3.20)**: what the vault's per-channel cap pushes out is kept as encrypted pages of 100 messages (`conversaArquivada.ts`), stored as blobs of the thumbnail class, which the store never evicts for room | The vault is one file written whole on every change; the older conversation has to live outside it | The number and size of those blobs, so roughly how much older conversation the device keeps. Which channel each page belongs to, and what it says, stay inside the vault |

Today the name on disk is the plain SHA-256 (`enderecoDe` in
`packages/client-core/src/armazem/referencias.ts`). Naming blobs by an HMAC of
the `sha` under a secret kept in the vault, so a known file can no longer be
confirmed, is a store format change and is still planned; inside the vault the
blobs would stay addressed by `sha`.

## The attested age of an account, for votes (from 1.3.20)

Only accounts created 5 days ago or more vote in polls. A vote is an encrypted,
padded MLS event, so the server cannot enforce the rule: each client does, with
an age the homeserver signs.

- **The source.** The homeserver signs `{address, criadaEm, servidor, keyId}`
  with its federation key, under its own context (`orwell:account-age:v1`).
  `criadaEm` is the first registration the server has for the account. A date
  the account writes about itself is never used.
- **The check.** Each client asks its homeserver (`account.age.get`), checks the
  signature and pins the first key per server for the session. A vote counts
  when it was cast at least 5 days after `criadaEm`. An unknown age does not
  vote.
- **What it reveals.** Any member can learn an account's creation date, and the
  server learns which accounts a member asks about.
- **Limits.** A homeserver can sign old dates for its own new accounts; the lie
  is signed, but no client can catch it. Accounts on another server have an
  unknown age in this version. Older clients count every vote, so two versions
  can show two totals for the same poll.

## Who may create a poll (from 1.3.21)

Creating a poll needs the "create polls" power (`votacoes`), given by a role.
The founder and `admin` always have it; no other role has it by default.

- **Enforced by the clients.** A poll is an encrypted message, so the server
  cannot judge it. Each receiving client checks the author's roles when the
  poll arrives, in server order (`Session.#votacaoSemPoder`), and stores the
  verdict. A poll from an author without the power reads as a plain message,
  with its text intact.
- **What it cannot stop.** An altered client can still send the poll; it just
  never shows as a poll on other members' devices. Polls the server received
  before the rule went live keep their card.

## Which device asks for a seat (`channel.rejoin.device`, from 1.3.25)

When a device asks the members of a channel for a new seat
(`channel.rejoin.request`), the server adds to the `channel.rejoin` it relays
the device key that connection proved at login. The client never states it. A
login without the device chain gets no `device`, and an older server sends none.

- **Why.** Members take out only that device's leaf. Before, the request named
  only the account, and a member took out every leaf of it with no proof of life
  in the epoch: an offline sibling lost its seat each time another device of the
  account asked.
- **What it reveals.** Members connected to the channel learn which of the
  account's devices asked. They already see every device key in the group's
  tree; the link between the request and one of them is new. The server learns
  nothing new.
- **The device signs the request (from 1.3.26).** It signs the channel, the
  account, its device key and the time with its device key (`prova`,
  `pedido-de-lugar.ts`). The server cannot make one. A member checks it against
  the device key at that account's leaf in its own tree; a proof more than 10
  minutes off, or not newer than the last one accepted for that device in that
  channel, does not count. That memory is in memory only: after a reload, a
  replay inside the 10 minutes can pass once more.
- **A lying server** can aim a repair at one device, never widen it, and cannot
  take out a leaf that looks alive. With a valid proof, whoever answers takes
  out only the named leaf and seats it again with a fresh key package, also when
  that leaf looks alive: the device itself says its seat stopped working.
  Without one (an older client, an older server, or a name the server changed),
  the named leaf leaves only if it has no proof of life in the epoch. In the
  account channel any sibling answers, at most once a minute per named device;
  in other channels a sibling answers only for a device added in the last day
  that it never saw in the channel; another account answers for any named leaf.
  So a wrong name costs at most a key package and a rekey of a device that
  already looks dead. The same request without a name keeps the old rule, which
  the server could always cause.
- **The server paces seat requests and names the turn to answer (from
  1.3.39).** Delivery rules in gateway memory only; no check a member makes
  changes. A device with no key packages on the server does not have its request
  passed on: it gets `ouviram: 0`, `retryAfterMs` and `keypackage.low`, and the
  request waits on that connection (at most 256 channels) until it publishes.
  Per account, device and channel, three requests go out, then one per 10
  minutes until the device stops asking there for 30 minutes. After a commit of
  a device is refused as stale within 60 s of its last claim, its claims for
  that account are answered empty for up to 10 minutes, or until a commit of it
  is accepted. Each relayed `channel.rejoin` carries `ordem`, that connection's
  turn among those that heard it, and the client waits its turn by it. A lying
  server can delay or drop a request, answer a claim empty, or choose who
  answers first; it could always drop a request or a claim, and whoever answers
  still checks the request. Nothing new reaches the server.

## The automatic crash signal (from 1.3.30)

A crash on a phone often leaves nothing behind: the system ends the tab for
memory and the page reloads with no card. So the app keeps a small mark in local
storage while it runs and clears it on a clean exit. At the next start, a mark
still there, a crash card that was shown, or an automatic reload becomes one
signal, sent through the bug route with "Let us contact you" off.

- **A closed list.** Each field is rebuilt from fixed values when the signal is
  made and again when it is read back (`cleanSignal`). The error message is
  never copied: only a phrase from `ENGINE_PHRASES` can go. No field can carry
  message text, a channel, an address or a key.
- **When it goes.** Once per start, with the vault open, the session online and
  the bug route announced. At most three a day per device and one a day for the
  same crash. Only a network failure keeps it for the next start.
- **What the person controls.** The switch in Help is on by default; turning it
  off also drops a waiting signal. Help shows the last signal word for word.
- **What it reveals.** No address is stored. The server learns that a device of
  an account that passed the signed request crashed, when, its class, its
  channel and entry counts, where a start died (`step`, from 1.3.33) and the
  vault size rounded to MB (`vaultMB`): roughly how much history that device
  keeps, never what is in it.

## Empty key-package claims (from 1.3.31)

- **The server remembers empty answers** for 10 minutes, in memory, keyed by
  claimer, target, bundle flag and devices named, and answers again without a
  store read or a nudge. A publish by the target ends it at once.
- **The answer says it is empty.** An empty bundle answer carries `semChaves`
  and `retryAfterMs`; the client waits before it claims that device again (30
  minutes, doubling up to 4 hours, or the server's wait if longer, capped at 24
  hours). A lying server can say a device has no package or ask for a long
  wait; it could always withhold packages. Delay, not exclusion, and it cannot
  add or replace a device.
- **An empty pool and a wait are two answers (from 1.4.20).** An answer with
  `retryAfterMs` and without `semChaves` says that the claim is held, not that the
  devices have no keys. The client then takes no conclusion about them.
- **The last packages are the account's own (from 1.4.20).** Another account, also
  one that shares a channel, never gets a device's last 5 key packages, and has a
  cap of 120 claims an hour for one target (600 for all such accounts together).
  Before, a member could empty the pool of a device that was offline, and that
  device had no seat until it came back. The caps are in memory only.
- **A device away for 14 days is not repaired by others (from 1.4.20).** A claim that
  names it gets no package of it, and the claiming account learns only that the
  device is either out of keys or away, not which.
- **Nudges stop when nobody answers.** A connection told its pool is low that
  did not publish within 60 seconds is not told again for 10 minutes.
- **A failed top-up** is written to the local diagnostic log
  (`keypackages-failed`) and stays on the device unless the person sends it.
- **An imported device** publishes `min(100, seats to ask + 10)` packages at
  login, at least 20: roughly how many channels it needs a seat in, which its
  subscriptions already give.

## Ed25519 without WebCrypto (from 1.3.31)

Some browsers have WebCrypto without Ed25519 (Chrome and Edge before 137,
Safari before 17, Firefox before 129). The MLS library sent every Ed25519 call
to WebCrypto when it existed, so those browsers could not make key packages,
sign commits or verify messages. A patch (`patches/ts-mls+1.6.2.patch`) checks
once and falls back to noble. Ed25519 is deterministic, so both paths give the
same bytes (`group.sem-ed25519-nativo.test.ts`). Keys and suite do not change.

## Importing the account file (from 1.3.26)

The account file (`.enclave`) with its password is the account. Importing it on
any device makes a new device of the account. From 1.4.0, into a full account,
it replaces the device the person chooses (see "Device replacement and device
names"). Up to
1.3.25 the import was a copy of the exporting device, and closed it.

- **How it gets in.** The importing device draws a new device key, certifies it
  with the account key in the file, and opens one short connection with the
  file's device key that may send five frames only (`hello`, `auth.begin`,
  `auth.finish`, `manifest.get`, `manifest.publish`) to publish the next manifest
  with the new key (`client-core/src/passagem.ts`). No subscription, no key
  packages, nothing in a channel: one channel frame from the old key would spend
  the exporting device's ratchet. Then the new device logs in with its own key.
- **There is no quarantine.** Whoever has the file and its password gets a full
  device of the account, the same power the file always gave. A file from a
  removed device is refused at login, and a full account refuses the import.
- **The detection is the notice on the other devices.** A key in the manifest
  that this device did not pair and had not seen puts "A new device joined the
  account." in the bell, with a "Remove" button. The server sends the new
  manifest to the account's live connections that ask for it, so the notice
  arrives at once. An import and a pairing on another device look the same.
- **What the server learns.** A login with the old device key, a manifest that
  adds a key from the same network address, then a login with the new key.
- A stolen file with a weak password is an Argon2id search away from a full
  device; the notice is how the account holder sees it.
- **What the file does not carry.** The bots that run on the exporting device (their
  settings and the passwords of their vaults) stay there since 1.4.20. A file saved
  while the vault was locked, or by 1.4.19 or older, still has them inside, sealed
  with the rest; the import drops them. Such a password opens nothing without the
  bot's vault, which never leaves its device.

## One password on every device of the account (from 1.3.26)

The account has one password, and it opens the account on each of its devices.

- **What travels.** A record `{ versao, sal, chave }`, where `chave` is
  Argon2id(password, `sal`): the vault key, never the password. It travels only
  inside the account channel (MLS) and inside the pairing box, the paths the
  account private key already takes. The server keeps the account channel event
  for its retention (30 days) and cannot open it.
- **Changing it.** The device re-seals its vault and sends the next version;
  each sibling re-seals when the record arrives. The higher version wins; at the
  same version, the lower key. The first change in an account whose devices had
  different passwords moves them all to the new one.
- **Checking it.** A new device asks for the account password after the six
  words; the password must derive the record's key with its salt. There is no
  separate verifier.
- **What it costs.** A password learned on one device opens the vault files of
  the others.

## The sender's echo without its bytes (`slim-echo`, from 1.3.40)

A client that announces `slim-echo` gets its own application messages back
with `ciphertext: ""`: the `seq`, the `ref` and the channel. Its other devices
and every other connection get the full event; commits keep the full echo.

- **Why.** The sender already holds what it sent; the full echo doubled the
  download of every large message.
- **How the sender recognises it.** By the ledger mark it kept for that `ref`
  (at most 1000, in memory). A slim echo with an unknown `ref` is dropped and
  never reaches MLS; the catch-up still recognises the send by its bytes.
- **What a lying server can do.** Nothing new. An empty echo only confirms a
  send, which it could always confirm, drop or delay. An empty ciphertext is
  never decrypted, and the server already knew which connection sent which `ref`.

## Messages too far behind the channel (`stale-send-refused`, from 1.3.40)

A client that announces `stale-send-refused` has an application message
refused with `stale-epoch` when the channel is more than two epochs ahead of
the message (the window members keep keys for). Before, the server stored a
message no member could open. The client catches up, encrypts again and sends
once more; a second refusal is final, so a removed device cannot loop.

- **What the server reads.** The epoch in the plaintext header of an MLS
  `PrivateMessage` (RFC 9420), and nothing else. Federation does not apply the
  rule, and a client without the capability keeps the old behaviour.
- **What a lying server can do.** Refuse a message as stale when it is not; the
  client resends once, then shows the send failed. It could always refuse or
  drop a message, and a refused message is never stored.

## Gaps in a channel's history shown on screen (from 1.3.40)

Events a device could not read are kept in its vault (`lacunas`) and asked for
again, as before. From 1.3.40 the conversation shows one note where they were:
"Some messages here did not arrive on this device." The note goes when the gap
heals. The list is local only; no frame carries it. A server that withholds
events, or skips `seq` numbers, now leaves a visible mark; it gains no power.

## Structured formatting in posts (read from 1.3.40, written from 1.4.0)

A post or an edit can carry a formatted copy of its caption (`rich`,
`packages/protocol/src/rich.ts`): typed blocks and runs with marks, one of twelve
named colours and an optional link. A comment can carry a reply target.

- **Inside the ciphertext**, in types every client knows (`post`, `edit`,
  `post.comment`): no new frame, routing field or read signal. Capped at 24 KiB
  of JSON.
- **Never markup.** A schema-checked tree drawn by a whitelist switch
  (`TextoRico.tsx`) into React elements: no HTML string and no style from the
  payload. Unknown kinds, marks or colours draw as plain text.
- **No free colour.** Each theme sets the pixel value of the twelve names, and a
  test proves 4.5:1 contrast on every surface in all three themes.
- **Links.** `http` or `https` with a host only, checked by the schema and again
  by the reader; opened with `noopener noreferrer`. The address shows on hover,
  focus and long press, and screen readers hear it. New accounts keep plain-text
  links (`semLigacoes`).
- **Old clients** drop `rich` and show the caption, built from the document with
  every link written as `text (address)`.
- **The device signature (accepted limit).** An older schema drops the new
  fields, so a formatted post, edit or reply relayed (not live) to 1.3.39 or older
  does not verify there and is dropped as one relay item; it never marks a
  channel deaf. Live, MLS authenticates the sender. Readers ship two releases
  before any writer.
- **Old sibling devices.** An edit without `rich` clears the formatting; a
  republication without it does not remove the formatting of another copy.

## Reactions and replies on the friends feed (read from 1.3.40, written from 1.4.0)

Reactions (Like, Love, Care, Haha, Wow, Sad, Angry) and replies are messages in
the author's feed group, like comments: everyone in it sees who reacted with what
and who replied to whom. No anonymous reaction and no hidden count; counts are
computed on each device, so devices with different history can differ. The newest
reaction of each person wins; a client up to 1.3.39 counts only thumbs. Staff
pins and moderation (`pin`, `mod`) are in the schema but ignored by every fold;
their authority will be checked by receivers against room permissions, failing
closed.

## The group store beside the vault (from 1.3.41)

Each channel's MLS group state now lives in a record of its own beside the vault
(`grupos/armazemDeGrupos.ts`): on the web, keys
`<vault key>#grupo:<name>` in the vault's IndexedDB store; on the desktop, files
in `<account folder>/grupos/`. Each record is sealed with
XChaCha20-Poly1305 under a random key kept only inside the vault, with the
record's name as additional data, so a record renamed does not open.

| Visible without the vault | What it gives away |
|---|---|
| **How many records, and their sizes** | How many channels the device is in, and roughly how many members each has. Not which channels |
| **When records change** | Roughly how often some channel changed |

**Record names are opaque from 1.3.43.** In 1.3.41 and 1.3.42 the name was
`<generation>.<channel>`, so the disk listed the device's channels. From 1.3.43
it is 24 bytes of HMAC-SHA-256 of channel and generation under a key derived
from the records' key, which lives only in the vault. The first unlock on 1.3.43
renames every record once (read old, write new in one vault write, read back,
then drop the old).

- **Integrity.** A record is written in the same backend call as the vault that
  names it (one IndexedDB transaction on the web; on the desktop the records,
  the vault's atomic rename, then the deletions), so the group on disk is never
  behind the anchor on disk.
- **Versions.** A vault with groups in the store is version 4, and version 5
  once its record names are opaque; older builds refuse it as newer instead of
  opening it without its groups. The account file stays version 3, with the
  groups inline.

## The outbox on the device's disk (from 1.3.42)

A message is written to the device's disk before it is encrypted, so a reload,
a crash or an iOS kill does not lose it (`caixaDeSaida.ts`). One record per
message (web: `<vault key>#caixa:caixa.<id>` in the vault's IndexedDB store;
desktop: `<account folder>/caixa/`, mode 0600), removed on the server's echo,
on discard, or on the next start if the server already has it.

- **Plaintext, sealed.** XChaCha20-Poly1305 under a key derived (HKDF-SHA256)
  from the group store's key, which lives only in the vault; the record name is
  the additional data. Plaintext on purpose: after a reload the channel can be
  at a later epoch.
- **Visible without the vault:** how many messages wait, their ids (random
  UUIDs) and sizes. Not the channel, the time or the content.
- **Sent once.** A person's message whose id the server already stored is not
  sent again; a copy past the recovery bounds is folded by author and id by
  every receiver. The server can see a second ciphertext, not that it is a copy.
- Web writes use the vault's seal and ownership check. The account file never
  carries the records or their key.

## The paused connection on iOS (from 1.3.42)

A screen lock or app switch pauses the session instead of logging in again
(`pausaDaLigacao.ts`): the socket stays open, arriving frames are held raw in
memory (16 MiB bound, then fetched again by a new connection), nothing is sent,
and the vault is sealed for the pause. The server sees fewer logins and a
socket that goes quiet. The suspended tab keeps the account's Web Lock (or says
`pausa` on the BroadcastChannel), so a second tab cannot take the account
while the phone is locked; on return the tab checks the lock is still its own.

## The webhook bot (`orwell-bot`, from 1.3.42)

`apps/bot` is a member account run as a program, with its own address, vault
(password from a file or an environment variable, never the command line) and
device keys. The server cannot tell it from a person.

- **Who can post as it:** whoever reaches its HTTP port with its token (43
  characters, constant-time compare, never from the query string). Loopback
  unless `--allow-network`; in Docker, publish the port on the host's loopback.
- **What it learns:** everything in its channels from the moment it joins.
- **What it logs:** time, method, path, status, duration, connection state;
  never the token, text, channel or password.
- **The queue is in memory:** posts waiting when it stops are lost.

## The blob store on the server (from 1.3.43)

Large ciphertext between devices goes over HTTP (`/_enclave/blob/<sha>`) instead
of the signal relay: history between one account's devices, and an attachment
one member asked another for. The bytes are sealed before upload with a key that
goes end to end; the address is the SHA-256 of the sealed bytes.

- **Access** by a short-lived token from the authenticated gateway
  (`blob.token`), never a cookie. Class "account" reads only its own account's
  uploads; class "channel" is given only to an account seated in the channel and
  reads only that channel's blobs. Anything else gets 404, as for a missing blob.
- **Limits:** quota per account (512 MiB), ceilings per blob, per piece and for
  the disk, uploads in progress per account, and a 24 h life.
- **What the server keeps:** the sealed bytes in `<data>/blobs/` and one row per
  upload (address, account, channel for class "channel", size), both for 24 h;
  tokens, and the bytes each account downloaded (for the cap of 2 GiB an hour,
  1.4.20), in memory for 15 min and 1 h. That an account moved so many bytes between its
  devices, or in a channel, at a given time: the signal relay showed the same.
- A member removed from a channel keeps a token it already had for up to
  15 minutes, only for blobs it could read before.

## Welcomes per device (from 1.3.43)

When a Welcome seats exactly one device, the sender names that device in
`channel.send` (`device`), and the server keeps the newest two Welcomes per
device of the recipient (only for a device on record). `welcome.resync` still
gives every Welcome of the account. **What it gives away:** which device a
Welcome is for; the server already knew which device's key package was claimed,
in the same second.

## The channel cofre in use (from 1.3.44)

Clients write and read the cofre of community channels (not the account
channel, directs, feeds or the common room).

- **Stored per channel:** one entry per fact of the channel state (founding,
  roles, assignments, categories, rooms, banner and, from 1.4.20, bans, running
  timeouts and rooms in slow mode; not profiles yet). Each entry is
  the original signed payload, sealed with XChaCha20-Poly1305 under the channel
  key `K_canal`, with the channel address, entry name and key id as additional
  data.
- **Names:** the first 16 bytes of HMAC-SHA256 under `K_canal` of a logical name
  such as `sala:geral`. The server never sees the logical name; the same fact
  keeps the same name while the key lasts, so the server sees when an (unnamed)
  fact changes.
- **Padding** to a multiple of 1 KiB. The server learns the number of entries,
  their size in 1 KiB buckets and when each changes.
- **The key:** 32 random bytes made by a member, sent only inside the channel's
  MLS group (`canal.chave`) or the encrypted Welcome portrait. A removal makes a
  new key in the new epoch; the removed member cannot open what is written after.
  Entries under an old key are deleted by the next writer.
  From 1.4.20 a key that says it was made in an epoch the group has not reached is
  refused, and one kept by an older version is dropped: with it a member could fix
  the key for ever, because the key with the highest epoch wins.
- **Trust:** a reader trusts neither the server nor the writer: every item gets
  the checks of a relayed item (signature, author's device, block, tombstone,
  founder rule, role authority). A dishonest server can hold back, serve old
  entries or delete them: a delay.
- **Not yet (1.4.x):** a write key tied to the commit. Until then any seated
  account can write entries, and a removed member that still holds a
  subscription can fill the cofre up to its cap under the old key. Readers drop
  them; writers delete them.

## Windows desktop updates (from 1.3.44: by default without asking)

The packaged Windows app installs a new version at the next start by itself,
unless the person chose "Ask first" in Settings (a stored choice is kept; only a
missing or unreadable one falls back to the default). The checks do not change
with the mode: a valid Ed25519 signature from the key built into the app, a
newer version, the same manifest public on GitHub for 72 hours on this device
(24 if signed urgent) before any download, the installer's SHA-512 checked again
right before it runs, and UAC for an install to Program Files. What gets that
permission is the system's `cmd.exe`, then the system's PowerShell, with the
variables that would load a DLL or a module of the user's choice cleared (from
1.4.20). It does not stop a hostile program that already runs as the same person
from asking for its own permission. What the default
removes is the question before an update that passed all of this: whoever holds
the signing key could ship a version that installs without a question after the
wait. The next start says "Updated to <version>.", so an update is never silent.

## The public common room (from 1.4.0)

**What changed.** Until 1.3.x the common room of a server (the room every
account may join, the official Orwell community) was one MLS group of every
member. From the 1.4.0 server on, with `ENCLAVE_SALA_PUBLICA=on`, its text
rooms are a room the server keeps: events travel and are stored in clear to
the running server. Its voice rooms and its role rooms do not: see below.
Direct conversations, other communities, profiles, the account channel and
calls are unchanged: they stay end-to-end encrypted.

**Why this is not a loss of a protection that existed.** The common room is
open to any account on the server, and the operator can make an account like
anyone else and join. MLS never hid that room's text from the operator; it
only made the room expensive (one tree of every member, a 12 MiB frame at
about 3,500 leaves, every phone applying every commit).

**What the server can do with it.**
- Read every event of the room and its state (rooms, categories, roles,
  assignments, the room's name and topic, pinned messages), and keep them. The log ages out after the retention
  days; the state does not.
- Know who is a member, who is banned, by whom, and when.
- Withhold events, delay them, or serve them in another order (it gives the
  numbers).
- Refuse a send (rate caps, size cap, ban).

**What it cannot do.**
- Forge an event, change one, or attribute it to another account or device.
  Each event is signed by the author's device key over the room, the author,
  the device, the payload, the time and a per-device counter, under the domain
  `orwell:sala-publica:v1`. The device key is certified by the account key (the
  same chain as login), and every client checks both before it shows an event
  (`packages/client-core/src/salaPublica.ts`). A client never takes authorship
  from the server.
- Move an event to another room, or replay it as new: the room is in the
  signature, and the server takes each device counter once (`public_counters`).
- Accept an event from a device the account removed from its manifest.

**At rest.** Each stored event is sealed with AES-256-GCM under a key of the
server (`ENCLAVE_SALA_PUBLICA_CHAVE`, or `sala-publica.key` in the data
directory), bound to its row. A copy of the database without the key holds no
readable text. This protects against the loss of the database file alone, not
against the running server or anyone who holds both files.

**The backups carry both, in two files** (from 1.4.20 on). Without the key a
restored server could not read its own public room, so each night's set has the
database in one file and the keys in another. Whoever takes the whole set reads the
public room, which any account on the server can read as well. No private message
becomes readable: the server never has those keys.

**Calls in its voice rooms.** Each voice room of the public room has its own
small MLS group, at an address derived from the room. The first person in the
call makes it; the next ones join by its card, which the server gives only to a
member of the room who is not banned. The call's signalling and its media key
(SFrame, from that group's exporter) stay in the group: the server routes media
it cannot read, as in any channel. What the server learns: who is in which
voice room and when (the SFU knew it already, and the clients also say it in
the public room so people outside the call see it), and the size of the group.
A move between voice rooms (`voice.move`) is an order in the public room,
stored like its other events: the server sees who moved whom, from which room
to which. The moved person's client checks `mover` before it obeys.
Hanging up sends `member.left`, and a remaining member removes the leaf; the
last person to leave leaves their leaf in the tree until the next person joins
and the group moves on, and that device has already dropped its keys.

**Profiles.** A profile never goes to the public room (encryption rule,
2026-12-01): the client does not send one there, and the server refuses the
type (`pub-tipo`). Names and portraits of other members come, as before, from
the groups people share.

**Names in the public room, by sealed relay (from 1.4.5, option A).** A member
with no group in common with someone still needs a name to show. So each
client signs a LIGHT profile of its own for the room: its display name and its
version, nothing else (no portrait, no bio, no status), under the domain
`orwell:nome-publico:v1`, with its device key certified by the account key. A
client that lacks names asks the server (`pub.names.ask`) with a one-time
X25519 key and the addresses. The server passes the request on, never stored,
to the owners of those names who are online and visible, each for its own
name, and to up to two other members it draws from the longest joined. Each
answers with the signed names it holds, sealed to the one-time key
(X25519, HKDF-SHA256, XChaCha20-Poly1305, bound to the room;
`packages/crypto/src/seloDeNomes.ts`). The server relays the ciphertext to the
asker (`pub.names`) and keeps nothing. The asker checks every signature and
device chain itself and keeps the newest version per person.
- What the server learns: who asked for which addresses and when, which
  connections it asked, and the size of each answer. Never a name, in memory,
  in the database or in a log.
- What a relaying member can do: answer with fewer names, an older version of
  a name, or nothing. It cannot invent or change a name, nor move one to
  another person or room: the owner's signature covers the name, the version,
  the account, the device and the room.
- What a member learns: the names of members of the room, which is what a
  name in a public room is for. A member that holds signed names keeps up to
  600 of them in its vault, to answer newcomers.
- An invisible owner is never asked directly: an answer from it would say it
  is online.
- A device removed after it signed: a client that knows the removal drops the
  name, as it drops that device's events.
- Optional on both sides (`sala-publica-nomes` in `hello` and `hello.ok`); an
  older client or server sees no new frame.

**Rooms given to roles.** In the official community, a room assigned to roles
is born private: it is its own MLS group, a child of the public room, with the
rules of "Private rooms" below. Its name, messages and members are not in the
public room. Entitlement is read from the public room's roles and
assignments, which the server holds in clear: the server therefore knows who
holds which role, and so who may be in a role room, but not what is said there
or what the room is called. Old clients (before 1.4.0) are never seated.

**Old clients during the transition.** A client before 1.4.0 does not know
the public room and stays in the old MLS common room until the operator closes
it (`ENCLAVE_SALA_COMUM_MLS_ATE`, set with the minimum version, D5); the two
rooms do not see each other's messages in that window.

**The member list (from 1.4.1).** Until that same cut, the list the server
gives (`pub.members`) is the public room's members plus the accounts still
subscribed to the old MLS common room (banned accounts left out); the server
held both sets already. A client that announces `sala-publica-membros` also
gets `pub.member` when an account joins or leaves (or is banned), so the list
moves live: the server says nothing there it did not already know, and every
member could already read the list.

**The founder's migration (from 1.4.1).** The founder's device moves the
community's rooms, categories, roles and assignments into the public room as
signed events. If the send rate cuts it, the device waits and goes on, and it
runs again at a later join while the server holds fewer rooms, categories or
roles than the device (counts from `pub.joined`). Nothing here is unsigned;
the server still cannot write state in anyone's name.

**The ban.** A member with `banir` (and the founder and admins), over someone
below them, can ban an account. The server holds the ban on every device of
that account and at every later connection, and keeps the account out of the
old MLS common room too (no card, no subscription, no send), and out of every
voice room's group. With no known founder nobody can ban (the rule fails
closed, as since 1.3.38).

## The ban in communities (A-015, from 1.4.0)

In a community (an MLS group) the ban is a fact the members hold, not the
server. It travels on `role.assign` (`ban`, with its own stamp, newest wins),
and counts only from someone with `banir` over the subject (never the founder,
never oneself, fail closed without a founder). The banner's device removes the
subject's leaves at once. Every honest member then refuses to admit that
account (`this account is banned from this channel`), and a member with
`banir` who sees it admitted anyway removes it again.

What it does not do: a member with an altered client can still admit the
banned account, which then reads what is said until an honest member with
`banir` commits the removal. The banned person keeps what they read before. The
server does not know the ban in a community: it never reads the group's state.

From 1.4.20 the bans, the timeouts and slow mode also reach who joins later: in
the encrypted Welcome portrait, in the channel cofre and in the join cascade, as
their author signed them. The newcomer checks the power of the signer, so an
inviter cannot invent one. An inviter with an altered client can still leave
them out; the cofre, when the channel has one, brings them.

## Who may act: the receiver checks (from 1.4.20)

The server cannot refuse an act it cannot read, and a button that is not shown
stops only honest clients. Each receiving device asks whether the sender may do
what it says (`sessao/receiverAuthority.ts`), live, in recovery, in a report, in
the Welcome portrait and in the channel cofre. Until 1.4.19 it did not ask for
these: deleting the community, changing a room, a category or the name.

- **Deleting a community** counts only from someone with `eliminar`, with a known
  founder. In a direct conversation the other person can delete nothing on this
  device. This account's own devices always can.
- **Rooms, categories, the name** count only from someone who may arrange them.
  A device that holds nothing yet takes them from any member as provisional: the
  first statement with authority replaces them, whatever its date.
- **After a ban or an expulsion**, what the person signs no longer counts when a
  member passes it on, because a signature has the date its author chose. What
  they did while they had the power stays, for everyone.
- **Dates in the future.** The reference is the server's minute for the event, the
  same for every device. Up to 2 h 10 min past it, the date counts. Up to a day,
  the act counts from that minute. Past a day, it only fills what is empty.
- **What it cannot stop.** A client older than 1.4.20 still takes forged acts, and
  an administrator on an old client can sign a forged room again without knowing.
  An inviter with an altered client chooses what a newcomer sees first: it can
  hold facts back, or pass on what a former administrator who is its accomplice
  signed. The first statement from someone with authority corrects it. A removal
  from the group is a commit, and any member can still commit one.


## Voice rooms are voice only, text rooms text only (from 1.4.0)

A voice room carries calls and no text. A text room, and the default room of a
community, carries text and no call. A direct conversation carries both.

- **Enforced by the clients.** The room is a label inside the ciphertext, so
  the server cannot judge it. The sending app refuses (`Session.send`), and
  each receiving app drops text in a voice room and call signalling in a text
  room when it arrives, in server order (`RoomKindRule`). The call engine
  refuses to join a text room before the microphone opens.
- **The cut minute.** Only events the server received from
  `ROOM_KINDS_SPLIT_SINCE_MINUTE` on are dropped. Text written in a voice room
  before that minute stays in the vault and is not drawn. An event with no
  server minute (a report from another member) is judged by the device clock.
- **The kind of a room is signed state.** Only a statement from someone who
  may manage rooms (`gerirsalas`) changes the kind of a room. A member without that power cannot turn a voice
  room into a text room, or the reverse, by republishing it.
- **What it cannot stop.** An altered client can still send across the rule;
  honest members drop it, and only the sender sees its own line. An app older
  than 1.4.0 has no gate: it still sends, and still stores what others send.
  An app older than 1.4.0 that manages rooms also accepts a forged kind change,
  and if it republishes the room, the kind travels with its authority.

## Private rooms (from 1.4.0)

A private room is its own MLS group, a "child" of its community. Until 1.4.0 a
room was only a label inside the community's group: every member held the keys
to every room, and a "restricted category" only hid rooms on screen. A private
room is different: a member who is not entitled has no key to it.

**Who is entitled.** Decided by each member's client from the community's own
permission state, with one rule (`direitoAoFilho`,
`packages/protocol/src/salasPrivadas.ts`):

- the community's founder, always;
- holders of the built-in `admin` role, always;
- holders of a role that the room's access list names;
- people the room's access list names.

No other role and no power sees every private room. A moderator role sees a
private room only when that room grants the role, as a Discord channel
override does. A person who leaves or is expelled from the community loses
every private room of it.

**What a member who is not entitled holds about the room: nothing.** The
community's group carries no record of the room: no name, no topic, no
category, no position, no pointer to the child group, no member list, no
unread count, no voice presence. All of it lives only in the child group. A
`<#room>` pill to a room the reader cannot see reads the same as a pill to a
deleted room. The real-server test
(`packages/client-core/src/session.salas-privadas.rede.test.ts`) searches the
device of a member who is not entitled (vault, channel list and every event
the session emitted) for the child's address, the room's name and its
messages, and finds none.

**What the server sees.** The content, the name and the topic are encrypted
as in any channel. The server sees one more channel with an opaque random
address (`moradaDeSala`), whose subscribers are a subset of a community's,
with its size and the times of its traffic. From timing and membership it can
infer that the two channels are linked. It cannot read either.

**No claim for a child.** A child group is debuted with no `channel.claim`, so it
does not count against the cap of communities per account, and private rooms have
no cap of their own (decision D2). Any account could, in principle, debut an
address before its creator does. It cannot guess one: the address is random, from
`moradaDeSala`, with the same number of random bytes as every opaque channel
address, so taking a child's address in advance is not practical. The creator
debuts the address before anyone else learns it.

**Changing the access list.** Only the founder, an `admin`, or a member who
holds `gerirsalas` in the community and is entitled to the room as it stands
may change who sees it. Such a manager may add or remove only roles and people
below their own place in the hierarchy (`podeDefinirAcesso`). Every receiver
applies the same rule to every `filho.meta` it receives, with the community's
state. A child stays linked to one community for life: a `filho.meta` that
names another community is refused.

**Fail-closed.** When this device does not know the community's founder (the
1.3.38 rule), no one is entitled and no one is removed. Nothing from the child
is accepted until the community's state is known: stored payloads are held in
a bounded queue (256 per room, oldest out first) and judged again when the
state arrives; live call signals and typing are dropped, never held. The same
holds for a room whose Welcome snapshot named a link that did not verify: its
traffic waits for a valid one. The queue lives in memory: a reload before the
community's state arrives loses what it held.

**Losing access: the removal bound.** Two things happen, at two speeds.

- **Writing stops at once.** From the moment a member's device holds the
  community change (a role taken away, a name removed from the list, a
  departure), it drops every message from the account that lost access
  (`private-room-dropped`). This needs no commit.
- **Reading stops at the Remove commit.** MLS lets any member commit a
  removal, and honest members do it in turn: the online member with the
  lowest address at once, the next one 3 seconds later only if the removal is
  still due, up to ten members. With at least one honest member of the room
  online and holding the community change, the commit is made within
  `LIMITE_DE_REMOCAO_MS` (27 seconds) plus delivery. With nobody of the room
  online, it waits for the first one to come back. Until that commit, the
  removed account can still decrypt what is sent in the room. What it already
  read, it keeps. This bound is stated here because it is not better.

**Joining.** When an account becomes entitled, a member of the room adds its
devices, in the same turn order, and then sends the room's whole history again,
each line still signed by its author over the room's address, so the newcomer
reads what was said before (as on Discord). Granting access to a room grants
its past: the Access sheet is where that choice is made. The founder and admins are in every room, so
they do most of the seating. The newcomer gets the room's link and state in
the Welcome snapshot, each item with its original signature.

**An altered client inside the room** can add any account to it, because MLS
lets any member commit an Add. Honest members detect an added account that is
not entitled, or a device that does not declare the capability, and remove the
leaf, on the next epoch, in the usual turn order (`planoDeMembros`). An honest
client also refuses to seat such an account in the first place, before any
key package is spent. The window is one commit plus the turn order: the same
class as "any member can commit" in every channel today. The real-server test
has an altered member seat an outsider and the honest founder remove her.

**Old clients.** A device that does not declare `EXTENSAO_SALAS_PRIVADAS`
(every version before 1.4.0) is never added to a child group, so it never sees
a private room and never receives a payload kind it does not know. An account
with one 1.4.0 device and one older device: only the 1.4.0 device is seated,
and the history between the account's devices never sends a private room's
content to the older one (`historiaDoFilhoParaIrmao`). The account's own state
between its devices (read marks, archive marks, channels left, the pairing
snapshot) names a private room only when every device of the account can be
seated in one, so an older sibling never learns a private room's address. The
room's managers see how many entitled people need to update. Checked against
real 1.3.36 and 1.3.39 cores (`scripts/e2e-mixed-versions.mjs --salas-privadas`).

**Converting a restricted category (D6).** A restricted category from before
1.4.0 was readable by every member. When a manager makes it private, the
client copies its old messages into the new group (`filho.copia`). Each
message keeps its author's own signature, made over the community's address,
and every receiver checks it against the community's tree or the author's
device manifest. A message with no signature (written by a client older than
signed authorship) is kept only on the word of the manager who copied it, and
is shown as copied by them, never as the author's own signed words. A copy
with a broken signature is dropped. A member seated after the conversion gets
the same copies again from whoever seats them: signed copies may be relayed by
any member (the signature is the proof), unsigned ones only by a manager. The old messages stay on the devices that
already held them: making a room private protects what is said from then on,
not what every member could already read. The dialog says so.

**Voice in a private room.** The room's calls use the child group's SFU scope
and SFrame keys from the child group's exporter, so a member who is not
entitled cannot join or decrypt the call. Call signalling and typing in a
private room are taken only from entitled members, on both the stored and the
ephemeral paths: a member who just lost access is not heard, before any Remove
commit. Covered by a real-server test.

**Visibility and the default (D2, Discord parity).** Every room of a community
is seen by all its members unless someone makes it private: a new room is open,
and "Private" is a switch its creator turns on (or a later "Make private").
Visibility and encryption are separate questions. Every room is end-to-end
encrypted: an open room in the community's group, a private room in its own
group. In the official Orwell community, rooms given to roles are private.

**Lazy groups.** A private room's group is made only at the first message or
when its access list names someone. Until then the room exists only on the
creator's devices; the server sees nothing. Rooms of one private category share
one group.

**Opening a private room (D2, "can be opened later").** The founder or an
`admin` may open a private room. Its rooms move to the community, and its whole
history is copied into the community: from that moment everything said in the
room is readable by every member, and the dialog must say so. Each copied line
keeps its author's signature, made over the room's own address, and every
member checks it against that address and against the author's device in the
community's tree or manifest; a line with no signature is shown as copied by
the person who opened the room. Only the founder or an `admin` may open a room,
because that is the one rule a member who never saw the room can check. The
room's group is then retired: a tombstone, and every device leaves it. A client
older than 1.4.0 gains the room and reads it from then on; it cannot verify the
old lines (signed over an address it never knew), so it does not show them, and
nothing else changes for it. A member who joins the community later gets the opened
lines too: a founder or admin device that sees the new account sends them again,
and the newcomer checks them the same way. This tells the community, again, the
opened room's address, which every member already received with the lines.

**Deleting a private room (1.4.22).** Whoever may manage the room's access may
delete it. When it is the only room of its group, the group is retired with the
same tombstone as above and nothing is copied to the community: every device
since 1.4.0 leaves the group and forgets its history when it reads it. One room
of a private category goes with a room tombstone inside the group, which stays
for the other rooms; its lines stay in the members' vaults and the app does not
show them. This is a rule of the apps: a device that is offline keeps the room
until it connects, and an altered app, or a copy someone made, keeps what it had.

**Phones keep closed rooms sealed.** On a phone (iPhone, iPad, Android) the
group of a private room stays as stored bytes in the group store until the
device needs it: a message arrives, the room is caught up, or something is
sent there. Only then is it decoded. Until then the phone does no
housekeeping in that room (profile resends, seating its own missing devices,
anti-entropy): another device of the room does it, or this one when it opens
the room. This changes no rule above; it is memory, not access.

## Device replacement and device names (from 1.4.0)

**The fifth device replaces one.** An account has at most four devices. From
1.4.0 a fifth device does not fail: the device that pairs it (or the account
file screen) proposes the least recently used device to leave, and the person
confirms or picks another. The proposal reads the last login day the server
keeps per device (D3). Three guards hold in every path: never the acting
device, never the last device that holds the account key, never a device
outside the manifest. The device that leaves is named in the pairing
certificate and revoked in the SAME manifest version that adds the new one, so
there is no moment with five. It then follows the revocation path ("A revoked
device"): it is told who replaced it and when, and cannot log in again or add
itself back.

**With the account file.** The file plus its password can now evict a device:
that was already enough to add one, and the evicted device and every other
device of the account show "A device was replaced". A stolen file and password
remain the whole account, as before ("Importing the account file").

**Names.** A person can name each device. The name lives in the account's
encrypted state (preference `aparelho.<digest of the key>`), shared only with
the account's other devices; the server never sees it. A device older than
1.4.0 keeps the unknown preference and shows the device by the date it was
added.

**One call per account on every path.** When the account joins a call on
another device, this device leaves its call (the SFU did this since 1.3.25;
from 1.4.0 the mesh path does too) and names the other device. The signal
travels inside the encrypted channel.

**What it cannot stop.** An older host (before 1.4.0) still refuses a fifth
device (Erro 717). The least recently used choice is only as good as the day
the server reports: a server that lies about days can make the proposal wrong,
but the person confirms, and the guards above do not read the server.

## Media compression on the device, before encryption (from 1.4.8)

- **Where it happens.** Photos and videos are made smaller on the sender's
  device, before encryption (`packages/ui/src/lib/compressao/`). After
  encryption the bytes are noise that nobody can shrink, the server least of
  all. No media is sent anywhere to be processed: no network call, no third
  party code (WebCodecs, Canvas and a small MP4 reader and writer of our own).
- **No metadata leaves.** Every image that goes out is stripped of Exif, GPS,
  XMP, IPTC and comments, including an image that already fits and is not
  re-encoded, and an animated GIF. A JPEG keeps only its orientation tag. A
  re-encoded video carries only the tracks; its container is written new.
- **Send original.** The person can send a file as chosen (per video, or by
  default in Settings). The original still loses its metadata where it is an
  image; a video sent as original keeps its picture and sound, within the 25 MB
  limit, in a container written new, and the composer says so. A video that
  cannot go without its metadata (a container this reader cannot rewrite, sound
  it cannot copy, a remux that fails, a WebM with Tags or Attachments) is refused
  with Erro 892; it never goes as it is (from 8/12/2026).
- **What the server learns.** Nothing new: the sizes it sees are the sizes of
  the encrypted parts, as before, now smaller.

## The muted video preview in the feed (from 1.4.8)

- **Only bytes already on the device.** A preview plays only when the video is
  already in this device's store. Looking at a post never asks other members
  or the server for bytes: a preview that fetched on visibility would tell
  others "this person is looking at this post now".
- **Who can turn it off.** It is on by default and a switch in Settings turns it
  off; with reduced motion it never starts by itself, and with Save-Data it
  does not start.

## Community feed rooms (from 1.4.8)

- **What a feed room is.** A text room with `layout: "feed"`. Posts are
  ordinary `post` payloads with `room`, inside the channel's MLS group; a private
  feed room is its own MLS group, like any private room. Older clients see a
  text room and keep working in the channel (mixed-version rounds).
- **Staff acts are judged by every receiver.** Pin (`fixar`) and hide or lock
  comments (`moderar`) travel as `post.reaction` with the reserved `pin` or `mod`
  field. Who acted is the MLS-authenticated sender. Each receiver checks that
  sender against the room permissions; an act without the power, or a check
  that cannot answer, changes nothing (fails closed). A forged act from a member
  with an altered client is therefore ignored by honest clients.
- **Hidden is not deleted.** A hidden post leaves the room for members on honest
  clients; whoever already holds it, holds it, and staff still see it, so they
  can show it again.

## Invite links that work with nobody online, and Explore (from 1.4.9)

**Invite links.** A link is `/app/l/<channel>#<id>.<secret>`. The secret is only in the
fragment, which a browser never sends. From it come the key that seals the community's card
(an MLS `GroupInfo` with the ratchet tree) and the key that signs the joiner's proof. The
server keeps the maker's signed token and the newest sealed card; it cannot open the card
and cannot sign a proof, so it cannot add anyone. A joiner opens the card and sends an
external commit whose authenticated data carries the token and the proof.

- Layer 1, the same on every member and on the server before the commit takes the epoch: the
  token verifies (device chain, signature, this group) and the proof covers the commit's
  epoch and the joiner's leaf. A commit the members would refuse never takes the epoch.
- Layer 2, each device with its own state: the token's device is a member, its maker may
  invite (founder or `convidar`), the link is not revoked or expired, the person is not
  banned. A failure never refuses a commit: the person is hidden at once and the first
  device that may expel removes them.
- The gate: links are made and cards refreshed only while every device of the founder and of
  every administrator declares the capability. Older clients apply external commits as any
  commit and see removals as ordinary removals: no fork (`scripts/e2e-invite-link-mixed.mjs`).
- A card carries the tree: **whoever holds a link can read the member list (addresses) without
  joining.** Accepted, and said where a link is made: "Anyone with the link can see who the members are." It also carries the channel cofre key, so a joiner reads the community state at once.
- From 1.4.11 a card also carries the community's live Explore listing links (secret and
  signed token). A link's secret reaches only the members of the moment it is made, so a
  stranger who joined by a private link with nobody online did not know the listing's link,
  and the next "Join" from Explore got a stale card. A listing's link is public already (the
  listing carries it whole), so this gives a link holder nothing new. **A private link never
  travels in another link's card:** with nobody online, a join by one private link still
  leaves the community's other private links stale until a member who knows them comes online.
- What the server can still do: refuse service (withhold or swap cards, drop commits). A
  swapped card fails on the joiner (Erro 381) and changes nothing in the group.

**Explore.** A listing is opt-in by the founder or an administrator, signed by their device;
an administrator proves the role with the stored signed `role.assign` chain from the founder.
Every device verifies each listing before showing it; a changed listing is dropped.

- Public to everyone and readable by the server: the name, the description, the icon, the
  approximate member count over time and the signer's address. Until the 1.4.20 server the page
  also named the founder and the administrators in the role proof when an administrator had
  listed the community. The proof now stays on the server, which checks it.
- When an administrator loses the role, the server keeps the signed role change that proves it
  (`explorar_contestacoes`), so the old proof does not list the community again.
- The listing carries a whole invite link, on purpose: "Join" needs nobody online. So the
  member list of a listed community is readable by anyone who takes its card (rate-limited).
  This is accepted by decision, with a warning: the Explore confirmation
  (`strings.explore.privacy`) and the invite-link section (`strings.explore.membersVisible`)
  both say "Anyone with the link can see who the members are."
- Messages and rooms stay encrypted. The server can hide a listing, refuse one, and lie about
  the member count (shown as "About N members"). It cannot change a listing or attribute one
  to an account it does not hold.
- At most 4 listings per account, in any state (a hidden one keeps its slot). Search and sort
  run on the device: the server never sees what a person searches for.

## Other known limits

- **Removal is forward-only.** A removed member keeps what it already received.
- **Redaction is a request.** Nothing erases bytes from someone else's disk.
- **Local history is protected only by the vault**, as strong as the passphrase
  or OS store behind it.
- **Older devices may still advertise a classical suite.** Leaves from before
  1.4.12 also list the X25519-only suite, but they support X-Wing, the suite
  their groups already use, and nothing selects the classical one.
- **Live presence is relayed to channel-mates.** Memory only, no history, not
  federated. From 1.4.5 the members joined to the public common room count as
  channel-mates (offline when one leaves or is banned); invisible accounts are
  never announced.
- **Subscriptions are social-graph data.** Fixing that needs private information
  retrieval or blinded tokens.
- **The browser keeps the identity key in the page.** The desktop app keeps it
  out of the renderer.

## Design decisions that follow

- **No account recovery:** it would mean holding what restores access.
- **Per-channel groups:** key possession, not a server, enforces who reads what.
- **Roles are client-enforced:** a hostile server can drop messages, not promote
  itself.
- **No request logging by default:** an access log is an activity record.
- **Chronological feed:** no ranker, no reason to collect behaviour.
- **Remembering the session is a box, not a mode:** the passphrase always opens
  the vault.

## Operator responsibilities

If you run your own server (`infra/.env.example`, `infra/docker-compose.yml`,
`infra/Caddyfile`):

- **Retention.** `ENCLAVE_RETENTION_DAYS` (default 30, 0 keeps nothing beyond
  live delivery) is your main dial. It deletes events and their timing, not
  subscriptions or `channel_epochs`.
- **Federation is off by default.** An empty `ENCLAVE_FEDERATION_ALLOWLIST` means
  off, not open. Name only peers you trust: a peer's signature proves nothing,
  because its key comes from the peer.
- **Common room is off by default.** Read "Common room" before setting it.
- **Community mode is off by default.** `ENCLAVE_COMMUNITY_MODE=true` lets every
  account see which accounts exist. Only where everyone already knows each other.
- **Logging.** `ENCLAVE_LOG=debug` logs requests; do not leave it on. Your proxy
  and host keep their own logs with IPs and times unless you change them. On
  orwell.pt the front nginx logs requests without IP addresses and keeps no
  error log (`infra/nginx-enclave.conf`, since 19 November 2026).
- **Calls.** Without an SFU port, calls use a mesh, which shows participants'
  IPs to each other. Without your own STUN and TURN (`ENCLAVE_TURN_URLS`),
  clients use no ICE servers at all: since 1.3.15 no third party learns of a
  call. A mesh call then reaches only the same network, and the app says so.
  orwell.pt runs its own SFU and TURN.
- **Abuse reports** are plaintext files in `<data>/denuncias/`. Decide on purpose
  whether backups include them and who can read them.
- **Pre-1.0 databases** hold a readable social graph. Protect or destroy them.
- **Locked channels** (a forged commit) can only be unlocked by you.
- **Your web users run whatever your server sends them.**

## Reporting a vulnerability

Read SECURITY.md. In short: write to orwell.eu@proton.me before telling anyone
else, and do not open a public issue for anything that exposes messages,
accounts or a server. Things admitted here are not findings, but an argument
that the reasoning is wrong is welcome.

**The auto-lock waits for a history sync that moves (from 1.3.27, accepted risk).** A locked vault stops the history between devices, so a long sync on a phone left alone used to stand still. From 1.3.27 the auto-lock waits only while that history really moves on a visible page, for at most 60 minutes per sync. A stopped sync, a hidden page or the cap lock as always, and "Lock now" always locks at once. The risk: an unwatched device stays unlocked up to 60 minutes longer while its sync moves. Each lock goes to the diagnostic log with its reason.

**The common room card (from 1.3.27).** When the card is taken and no commit follows, the server tells the seated members (`channel.groupinfo.missing`), and one posts the card again, at most once a minute each. The server learns only that the card is missing, which it already knew.
