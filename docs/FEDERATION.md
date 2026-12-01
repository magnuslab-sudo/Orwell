# Federation: run a peer server (draft, 1.3.43)

Status: **draft for the people who offered a test peer in issue #8.** Not published yet. Two servers on one machine pass the local test (`packages/client-core/src/session.federacao.rede.test.ts`). No two live servers have federated yet.

## What federation does

Two Orwell servers that list each other carry each other's channels. A person with an account on server A can be a member of a room that lives on server B. Their app talks only to A. A passes their messages to B, and B passes the room's messages to A.

What crosses between the servers:
- the channel address, the kind of event (message, group change, Welcome), and the ciphertext;
- for a Welcome, the address of the one account it is for;
- a request for one key package of an account, when someone on the other server adds that account to a room.

What does not cross: the text, the files, the names of rooms, profiles, who on your side said what. Messages are end to end encrypted with MLS. Neither server can read them.

What each server learns about the other's users: that an address exists (when a key package is asked for), and when someone on that side spoke in a shared channel. Not who, not what.

## Step by step

### 1. A name and a certificate

Your server's name is the host name people put after the `:` in their address, for example `peer.example.org`. It must:
- resolve in public DNS to your machine;
- serve HTTPS on port 443 with a valid certificate (Let's Encrypt is fine);
- send `/_enclave/*` to the Orwell server (Caddy or nginx; see `docs/DEPLOY-WEB.md` for a working proxy).

Federation always uses `https`. There is no setting to turn TLS off between servers.

### 2. Run the server

```sh
ENCLAVE_SERVER_NAME=peer.example.org \
ENCLAVE_DATA_DIR=/srv/orwell \
ENCLAVE_FEDERATION_ALLOWLIST=orwell.pt \
node --no-warnings=ExperimentalWarning apps/server/dist/main.js
```

On first start the server makes its federation signing key in `$ENCLAVE_DATA_DIR/server.key.json`. Keep that file and back it up: it is how peers know your server. It signs routing envelopes only. It cannot read any message.

### 3. The allowlist, both ways

`ENCLAVE_FEDERATION_ALLOWLIST` is a comma-separated list of server names. Federation is off when it is empty. A peer talks to you only if each of you lists the other. Write to us in issue #8 with your server name, and we add it on our side (first on a staging copy, then on `orwell.pt`).

### 4. Check it

From your machine:

```sh
curl https://peer.example.org/_enclave/health
curl https://peer.example.org/_enclave/federation/keys
curl https://orwell.pt/_enclave/federation/keys
```

The first gives `{"ok":true,"server":"peer.example.org"}`. The second gives your public signing key; the third ours.

Then a real test:
1. Make an account on your server, and one on ours.
2. With the account on ours, create a room and add your account by its address.
3. Your account sees the room appear. Send a message both ways.

### 5. What to send us when it fails

The server's log lines from the minute of the test (`journalctl` or the container log). They contain no message content. Never send `server.key.json` or the database.

## Limits today

These stay on the server where the channel lives, or on each person's own server, and do not federate yet:
- calls through the media server (SFU): a member of another server can join a call only if the call works peer to peer;
- the encrypted state store (`cofre.*`), the blob store for history between devices (`/_enclave/blob`), and the public common room;
- device pairing and history between your own devices work only inside your own server, as they always did.

## What the two-server test covers

`packages/client-core/src/session.federacao.rede.test.ts` starts two servers on loopback, each on the other's allowlist, and talks plain `http` between them through a test-only seam (`LigacaoAosPares` in `apps/server/src/federation.ts`; it is never read from the environment). Cases:
- an account of A is added to a room on B (the key package is claimed across, the Welcome goes across);
- a message from B reaches the member of A, and a message from A reaches B;
- both databases hold only ciphertext for the room;
- a server that is not on the allowlist gets no key package.

Found by this test and fixed in 1.3.43: a Welcome to an account of another server was never sent there, because a server learned its peers only from what peers had sent first. The recipient's server now becomes a peer of the channel when the Welcome goes out.
