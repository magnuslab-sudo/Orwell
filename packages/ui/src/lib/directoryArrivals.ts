import type { Profile } from "../bridge.js"

/** A profile that arrived live, without its inline portrait. */
export interface ProfileArrival {
  sender: string
  profile: Profile
  /** The message carried the portrait inline: the known reference stays until the directory is read again (A-087). */
  inlinePortrait: boolean
}

/**
 * The directory with the profiles of one task in it, in one copy (R1-45,
 * 1.4.20). A copy per profile was a copy of everyone for each person of a
 * page: 2,000 people, 2,000 copies. The newest profile of a person wins; with
 * nothing newer, the same map, and nobody draws again.
 */
export function withArrivals(directory: ReadonlyMap<string, Profile>, arrivals: readonly ProfileArrival[]): ReadonlyMap<string, Profile> {
  let next: Map<string, Profile> | null = null
  for (const { sender, profile, inlinePortrait } of arrivals) {
    const known = (next ?? directory).get(sender)
    if (known && (known.updatedAt ?? 0) > (profile.updatedAt ?? 0)) continue
    next ??= new Map(directory)
    next.set(
      sender,
      inlinePortrait && known?.avatarRef !== undefined
        ? { ...profile, avatarRef: known.avatarRef, ...(known.avatarMini !== undefined ? { avatarMini: known.avatarMini } : {}) }
        : profile,
    )
  }
  return next ?? directory
}
