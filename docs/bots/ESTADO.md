# Official bots: state

Branch `feature/official-bots`, from `release-1.4.6`. Not merged, not pushed, not deployed.

## Done

- `packages/protocol/src/officialBots.ts`: catalogue, manifests, config schema (with `runtime`).
- `apps/official-bots`: RSS/Atom, GitHub (poll; signed webhooks in the hosted runtime), uptime, welcome/rules; one host, one send cap per channel; browser-safe core plus Node parts behind `node.ts`.
- Run on this device, in the app: `LocalBotsManager` and `localBotsPort`; web host in the page (`apps/web/src/local-bots.ts`), desktop host in the main process (`apps/client/src/main/local-bots.ts`, IPC `local-bots:*`). Bot accounts made and kept on the device; their passwords in the person's vault (`localBots`). Started when the app opens, stopped on lock, close and loss of the vault; only the tab that owns the vault runs them.
- Add form with photo, name, channel, room and settings; On/Off per bot kept in the account state; Edit. Marketplace destination (rail between Me and Communities; phone tab second), sub-menu Featured, Bots, Themes, Emojis, Community; cards with manifests; Add to channel installs and starts the bot; On this device lists each bot with its status and Remove bot. Host on our servers: paid, Coming soon, gated by `entitlements.hostedBots`.

## Next

1. Hosted runtime: deploy target is a separate VPS (not the Orwell server), after payments exist.
2. Codeberg and GitLab adapters (`ForgeAdapter`).
3. Manual check in the desktop app and in two browser tabs (owner tab runs, the other shows stopped) before a release.
4. Bots 5 (scheduled polls, reminders) and 6 (Mastodon mirror): dropped for now by the owner.
