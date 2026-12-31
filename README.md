# Orwell 1.4.22 "Verbum"

Orwell gives your group a place of its own. Rally your gaming crew for a raid, or organise with your neighbours to deliver a petition to the town hall. Small teams, open-source projects, friends and clubs can use the same rooms, calls and tools.

## What you can do

- **Set up a community.** Group text and voice rooms into categories. Give organisers their own private room. Edit role permissions, order, colours and icons, and choose which roles appear separately or can be mentioned.
- **Talk and play together.** Send direct messages, join voice or video calls and share your screen.
- **Share the good bits.** Post clips and uncropped photos in a community feed. Orwell compresses photos and videos on your device before encrypting them by default.
- **Make decisions and handle requests.** Run polls with comment threads in polls rooms, use tickets for individual requests and moderate with timeouts and slow mode.
- **Bring people in.** Share an invite link that works when nobody in the community is online. List your community in Explore if you want people to find it.
- **Make it yours.** Find free official bots and themes in the Marketplace, including Aurora.

## In the app

These screenshots use demo data.

![Dark-mode post grid showing video, portrait photos and text tiles](docs/assets/orwell-feed.webp)

![Dark-mode Marketplace showing the coloured RSS, GitHub, Uptime and Welcome bot tiles](docs/assets/orwell-marketplace.webp)

![Dark-mode community properties showing members and their roles](docs/assets/orwell-members.webp)

![Dark-mode Moderation tab showing timeouts and slow mode](docs/assets/orwell-moderation.webp)

<img src="docs/assets/orwell-phone.webp" width="390" alt="Dark-mode phone view of the feed with a video preview and comments">

![Light-mode profile showing a grid of posts and media in different aspect ratios](docs/assets/orwell-profile-light.webp)

## Privacy

**E2E with post-quantum encryption before it was cool.**

Private community rooms and direct messages use end-to-end encryption with Messaging Layer Security (MLS). The hybrid X-Wing suite combines X25519 with ML-KEM-768. Voice, video and screen sharing use Orwell's SFrame implementation with keys derived from MLS. The server relays sealed data it cannot open. Each device verifies incoming changes to roles, rooms and permissions, so the server cannot grant itself those powers.

- **Official public Orwell community.** Its public text rooms are readable by the server by design. Its private rooms and voice calls stay end-to-end encrypted.
- **Explore and invites.** An Explore card makes the community name, description, icon, approximate member count and invite link public. It also exposes the addresses of the signer and any administrators in the listing's role proof. Anyone with an invite link can see the member list. The listed community's messages, rooms and calls stay encrypted.
- **Reports and metadata.** A member can send a decrypted message to the operator in a report. The server can see connection and delivery metadata, including IP addresses, opaque channel identifiers and who joins a call. Members can share what they see.

The full details are in the [threat model](docs/THREAT-MODEL.md).

### Official bots

RSS, GitHub and Uptime post updates and read nothing in your community. Welcome sees when people join and, if you enable rules acceptance, reactions to its own rules message. None of these bots reads your conversations. They run on your device while the app is open. RSS, GitHub and Uptime need the desktop app. Hosted bots are coming soon.

## Install

- **Web.** Open [orwell.pt/app](https://orwell.pt/app/).
- **Windows and macOS.** Get the installers and their SHA-256 checksums from [orwell.pt/transferencias](https://orwell.pt/transferencias/).
- **iPhone.** Open orwell.pt/app in Safari, tap Share, then Add to Home Screen. Notifications need the Home Screen app and iOS 16.4 or later.
- **Android.** Open orwell.pt/app in Chrome, open the menu, then tap Install app.
- **Linux.** On Ubuntu, Debian and Mint, the `.deb`. On other systems, the AppImage. Both are for 64-bit Intel and AMD.

## Run it yourself

Use Node.js 24 to match CI and the container. The homeserver uses `node:sqlite`.

```bash
npm install
npm run build
npm run server      # homeserver on port 8448
npm run dev:web     # browser app at http://127.0.0.1:5173
npm run dev:client  # desktop app
npm run e2e         # two local clients through the homeserver on port 8448
```

Run the homeserver and your chosen app in separate terminals.

### Deploy a homeserver

The Compose setup includes the homeserver and Caddy for TLS. For an existing nginx installation, see the [example nginx configuration](infra/nginx-enclave.conf).

```bash
cd infra
cp .env.example .env
# Set ENCLAVE_DOMAIN in .env before starting.
docker compose up -d --build
```

Choose the domain before creating accounts. Each account address includes the server name.

Behind your own nginx or another proxy, also set `ENCLAVE_FRONT_PROXY` in `.env`, as the example file explains. Without it, everyone who uses your server shares one set of limits.

| Variable | What it controls |
|---|---|
| `ENCLAVE_SERVER_NAME` | Public server name when running directly. Compose takes it from `ENCLAVE_DOMAIN`. |
| `ENCLAVE_RETENTION_DAYS` | Encrypted message retention for offline delivery. The example uses 30 days. Set it to 0 for live delivery only. |
| `ENCLAVE_FEDERATION_ALLOWLIST` | Comma-separated peer servers. An empty list disables federation. |
| `ENCLAVE_LOG` | Set to `debug` to enable request logging. |
| `ENCLAVE_SFU_PORT`, `ENCLAVE_SFU_ANNOUNCED_IP` | Optional media relay. Publish the port over UDP and TCP and set the announced address to one clients can reach. |
| `ENCLAVE_TURN_URLS`, `ENCLAVE_TURN_SECRET` | Configure your own STUN and TURN for direct calls across networks. |

See the [example environment file](infra/.env.example) for deployment settings.

## Security reporting

Email [orwell.eu@proton.me](mailto:orwell.eu@proton.me) to coordinate disclosure. Please test only with your own accounts. See the [security policy](SECURITY.md) for scope and timelines.

## Licence

Orwell is licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (AGPL-3.0-only). Copyright © 2026 Duarte Bivar and [contributors](CONTRIBUTORS.md). See the [commercial licence terms](COMMERCIAL.md) and [third-party notices](THIRD-PARTY-NOTICES.txt).

## Support Orwell

Orwell has no ads and sells nothing about you. Servers still cost money. If Orwell is useful to you, [buy it a coffee on Ko-fi](https://ko-fi.com/orwell_eu).
