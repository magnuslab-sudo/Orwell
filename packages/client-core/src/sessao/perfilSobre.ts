import { lerRich, PERFIL_LUGAR_MAX, textoDoRich, type RichDoc } from "@enclave/protocol"

/*
  The profile's place and About page (profile mockup, 12/2026), beside the
  session so `session.ts` stays under its ceiling. The session builds each
  `profile` payload in one place (`#payloadDoPerfil`) and reads our own profile
  from a sibling in one place (`#perfilProprioQueChega`); each takes these
  fields from here, with the email, which already travelled the same way.
*/

/** What the stored profile may hold here: written by this version, or by a newer one. */
interface CamposGuardados {
  email?: string | undefined
  place?: unknown
  about?: unknown
}

/** The place as it goes out: trimmed, at most `PERFIL_LUGAR_MAX`, or nothing. */
function lugar(valor: unknown): string | undefined {
  if (typeof valor !== "string") return undefined
  const limpo = valor.trim().slice(0, PERFIL_LUGAR_MAX).trim()
  return limpo === "" ? undefined : limpo
}

/** The About page as it goes out: a document that parses and says something, or nothing. */
function sobre(valor: unknown): RichDoc | undefined {
  const doc = lerRich(valor)
  return doc && textoDoRich(doc).trim() !== "" ? doc : undefined
}

/** The email, place and About of the `profile` payload. An empty or bad one stays home. */
export function camposDoPerfilParaOFio(perfil: CamposGuardados): { email?: string; place?: string; about?: RichDoc } {
  const ondeEsta = lugar(perfil.place)
  const pagina = sobre(perfil.about)
  return {
    ...(perfil.email ? { email: perfil.email } : {}),
    ...(ondeEsta !== undefined ? { place: ondeEsta } : {}),
    ...(pagina !== undefined ? { about: pagina } : {}),
  }
}

/** The same three fields from our own profile, sent by a sibling device. */
export function camposDoPerfilQueChega(payload: CamposGuardados): { email?: string | undefined; place?: string; about?: RichDoc } {
  const ondeEsta = lugar(payload.place)
  const pagina = sobre(payload.about)
  return {
    email: payload.email,
    ...(ondeEsta !== undefined ? { place: ondeEsta } : {}),
    ...(pagina !== undefined ? { about: pagina } : {}),
  }
}
