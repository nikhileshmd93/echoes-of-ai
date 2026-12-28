// Minimal WebAuthn (passkey / Touch ID) helpers — no dependencies.
const BASE = import.meta.env.DEV ? "http://localhost:8000" : "";

const b64uToBuf = (s: string): ArrayBuffer => {
  const b = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(b);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
};
const bufToB64u = (buf: ArrayBuffer | null): string | null => {
  if (!buf) return null;
  let s = "";
  new Uint8Array(buf).forEach((c) => (s += String.fromCharCode(c)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function post<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try { msg = (await res.json()).detail ?? msg; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return res.json();
}

export const passkeysSupported = () => typeof window !== "undefined" && !!window.PublicKeyCredential && window.isSecureContext;

function friendly(e: unknown): Error {
  if (e instanceof DOMException) {
    if (e.name === "NotAllowedError") return new Error("Touch ID was cancelled or timed out. Try again.");
    if (e.name === "InvalidStateError") return new Error("This fingerprint is already registered.");
    if (e.name === "SecurityError") return new Error("Touch ID only works at http://localhost on your Mac.");
  }
  return e instanceof Error ? e : new Error(String(e));
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function registerPasskey(): Promise<void> {
  const { challenge_id, options } = await post<{ challenge_id: string; options: any }>("/auth/passkey/register/options");
  let cred: PublicKeyCredential;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        ...options,
        challenge: b64uToBuf(options.challenge),
        user: { ...options.user, id: b64uToBuf(options.user.id) },
        excludeCredentials: (options.excludeCredentials ?? []).map((c: any) => ({ ...c, id: b64uToBuf(c.id) })),
      },
    })) as PublicKeyCredential;
  } catch (e) { throw friendly(e); }
  const r = cred.response as AuthenticatorAttestationResponse & { attestationObject: ArrayBuffer; getTransports?: () => string[] };
  await post("/auth/passkey/register/verify", {
    challenge_id,
    credential: {
      id: cred.id,
      rawId: bufToB64u(cred.rawId),
      type: cred.type,
      response: { clientDataJSON: bufToB64u(r.clientDataJSON), attestationObject: bufToB64u(r.attestationObject), transports: r.getTransports?.() },
      clientExtensionResults: cred.getClientExtensionResults(),
    },
  });
}

export async function loginWithPasskey(): Promise<void> {
  const { challenge_id, options } = await post<{ challenge_id: string; options: any }>("/auth/passkey/login/options");
  let cred: PublicKeyCredential;
  try {
    cred = (await navigator.credentials.get({
      publicKey: {
        ...options,
        challenge: b64uToBuf(options.challenge),
        allowCredentials: (options.allowCredentials ?? []).map((c: any) => ({ ...c, id: b64uToBuf(c.id) })),
      },
    })) as PublicKeyCredential;
  } catch (e) { throw friendly(e); }
  const r = cred.response as AuthenticatorAssertionResponse;
  await post("/auth/passkey/login/verify", {
    challenge_id,
    credential: {
      id: cred.id,
      rawId: bufToB64u(cred.rawId),
      type: cred.type,
      response: { clientDataJSON: bufToB64u(r.clientDataJSON), authenticatorData: bufToB64u(r.authenticatorData), signature: bufToB64u(r.signature), userHandle: bufToB64u(r.userHandle) },
      clientExtensionResults: cred.getClientExtensionResults(),
    },
  });
}

/** Where to send the user after Touch ID: only our own friendly hostnames are allowed. */
export function returnOrigin(): string | null {
  try {
    const r = new URLSearchParams(window.location.search).get("return");
    if (!r) return null;
    const u = new URL(r);
    if (!["optimus.wealth", "wealth.local"].includes(u.hostname) || !["http:", "https:"].includes(u.protocol)) return null;
    return u.origin;
  } catch { return null; }
}

/** Move the fresh Touch ID session to the friendly hostname (returns false if there's nowhere to go). */
export async function handBack(): Promise<boolean> {
  const dest = returnOrigin();
  if (!dest) return false;
  const { token } = await post<{ token: string }>("/auth/handoff");
  window.location.replace(`${dest}/auth/handoff?token=${encodeURIComponent(token)}`);
  return true;
}
