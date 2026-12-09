/** Pure helpers of the Explore screen (1.4.9). */

/** The letter shown in place of a missing icon. */
export function inicialDe(nome: string): string {
  const primeira = nome.trim().normalize("NFD").replace(/\p{M}/gu, "").charAt(0)
  return primeira === "" ? "?" : primeira.toUpperCase()
}
