import { signDeviceManifest, toBase64, type DeviceManifest, type DeviceManifestWire, type UserAddress } from "@enclave/protocol"

/**
 * What must go well BEFORE this device erases its vault.
 *
 * "Erase the account from this device" means this device. Up to 1.4.19 it left
 * every community, and leaving is an act of the ACCOUNT: the person's other
 * devices lost everything too. So the manifest decides:
 *
 * - `device`, and the account has other devices: only this device leaves the
 *   manifest, revoked by itself. The others stay in every community, and one of
 *   them takes this device's leaf out of the channels (`notarAparelhosDaConta`,
 *   every version since 1.4.0).
 * - `device`, and this is the last device: the account ends, so it leaves every
 *   channel first, as always.
 * - `everywhere`: leaves every channel and then revokes the other devices, which
 *   erase their own vault with that proof (`provaDeRemocao`).
 *
 * A device without the account key, or a server without revocation, cannot
 * change the list. The vault is still erased, and the device stays on the list
 * until another device removes it: the screen says so before.
 */
export type DeletionScope = "device" | "everywhere"

export interface AccountDeletionHost {
  readonly address: UserAddress
  readonly ownDevice: Uint8Array
  /** The ACCOUNT private key, if this device has it. */
  readonly accountKey: Uint8Array | undefined
  readonly serverRevokes: boolean
  readManifest(): Promise<{ lido: true; manifesto: DeviceManifest | null } | { lido: false }>
  /** The newest version of our own manifest this vault saw, if any. */
  versionSeen(): number | undefined
  /** The devices known to hold the account key. */
  keyHolders(): ReadonlySet<string>
  /** Whether the vault has any channel to leave. */
  hasChannels(): boolean
  /** Leave every channel; returns the ones that did not go. */
  leaveAllChannels(): Promise<string[]>
  publish(manifest: DeviceManifestWire, revoke: readonly string[]): Promise<{ ok: true } | { ok: false; reason: string }>
}

interface Reading {
  read: boolean
  manifest: DeviceManifest | null
  own: string
  others: DeviceManifest["devices"]
  listed: boolean
}

/** Reads the list and throws every refusal that is known before anything is done. */
export async function checkDeletion(host: AccountDeletionHost, scope: DeletionScope): Promise<Reading> {
  const read = await host.readManifest()
  /*
    A list that exists and did not come is not "no other devices": leaving the
    channels on that guess is the defect this module fixes. A vault that never
    saw a manifest (an old server), or with nothing to leave, goes on.
  */
  if (!read.lido && host.versionSeen() !== undefined && host.hasChannels()) throw new Error("device-revoke-manifest-unread")
  const manifest = read.lido ? read.manifesto : null
  const own = toBase64(host.ownDevice)
  const others = (manifest?.devices ?? []).filter((device) => toBase64(device.deviceKey) !== own)
  const listed = manifest !== null && others.length < manifest.devices.length
  if (others.length > 0) {
    if (scope === "device") {
      // Without a key holder nobody can add or remove a device of this account again.
      const holders = host.keyHolders()
      if (listed && host.accountKey !== undefined && host.serverRevokes && !others.some((device) => holders.has(toBase64(device.deviceKey)))) throw new Error("device-replace-last-key")
    } else {
      if (host.accountKey === undefined) throw new Error("device-revoke-no-account-key")
      if (!host.serverRevokes) throw new Error("device-revoke-unsupported")
    }
  }
  return { read: read.lido, manifest, own, others, listed }
}

/**
 * Returns whether the ACCOUNT ended: no other device is left with it. Only then may the
 * server be asked to forget it. A list that could not be read is never an end.
 */
export async function prepareDeletion(host: AccountDeletionHost, scope: DeletionScope, now: number = Date.now()): Promise<boolean> {
  const { read, manifest, own, others, listed } = await checkDeletion(host, scope)

  if (scope === "device" && others.length > 0) {
    if (!listed || host.accountKey === undefined || !host.serverRevokes) return false
    await publish(host, host.accountKey, others, [own], manifest!.version, now)
    return false
  }

  const stuck = await host.leaveAllChannels()
  // The account stays: deleting it would leave the person visible in the channels
  // it did not leave. The number goes in `cause` so the message can say it.
  if (stuck.length > 0) throw new Error("could not leave every channel, account kept", { cause: { canais: stuck.length } })
  if (others.length === 0) return read
  const self = manifest!.devices.filter((device) => toBase64(device.deviceKey) === own)
  await publish(
    host,
    host.accountKey!,
    self.length > 0 ? self : [{ deviceKey: host.ownDevice, addedAt: Math.floor(now / 1000) }],
    others.map((device) => toBase64(device.deviceKey)),
    manifest!.version,
    now,
  )
  return true
}

async function publish(
  host: AccountDeletionHost,
  accountKey: Uint8Array,
  devices: DeviceManifest["devices"],
  revoke: readonly string[],
  current: number,
  now: number,
): Promise<void> {
  const version = Math.max(host.versionSeen() ?? 0, current) + 1
  const manifest = signDeviceManifest(accountKey, { address: host.address, version, devices: [...devices], signedAt: Math.floor(now / 1000) })
  const answer = await host.publish(manifest, revoke)
  if (!answer.ok) throw new Error("device-revoke-manifest-refused", { cause: { reason: answer.reason, version } })
}
