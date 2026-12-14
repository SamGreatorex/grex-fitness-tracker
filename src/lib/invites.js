import { createHash, randomBytes, randomUUID, timingSafeEqual } from "crypto";
import { roleOf } from "./profile";

// A PT invites someone by email to be their in-person client. Invites live
// on the PT's row in the users table:
//   clientInvites: [{ id, email, name?, codeHash, invitedAt, expiresAt }]
// The emailed link is /join?pt=<ptUserId>&code=<code>. Only a hash of the
// code is stored, so the link can't be rebuilt from the database (which is
// why it's shown to the PT only once, when they send it). Accepting needs
// the code AND signing in with the invited email address.

export const INVITE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_PENDING_INVITES = 100;

// Lower-cased and trimmed, or null if it isn't a plausible address.
export function normaliseEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export const hashCode = (code) => createHash("sha256").update(String(code)).digest("hex");

// A new invite for `email`, and its one-time code (to put in the link).
export function newInvite({ email, name }, now = Date.now()) {
  const code = randomBytes(24).toString("base64url");
  const invite = {
    id: randomUUID(),
    email,
    ...(name && { name }),
    codeHash: hashCode(code),
    invitedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + INVITE_DAYS * DAY_MS).toISOString(),
  };
  return { invite, code };
}

export const isExpired = (invite, now = Date.now()) => new Date(invite.expiresAt).getTime() <= now;

// The PT's invites that can still be accepted.
export const pendingInvites = (pt, now = Date.now()) => (pt?.clientInvites ?? []).filter((i) => !isExpired(i, now));

// The invite (and its index in pt.clientInvites) whose code this is, or null.
export function findInviteByCode(pt, code) {
  if (typeof code !== "string" || code.length < 16 || code.length > 100) return null;
  const want = Buffer.from(hashCode(code), "hex");
  const list = pt?.clientInvites ?? [];
  for (let index = 0; index < list.length; index++) {
    const have = Buffer.from(list[index].codeHash ?? "", "hex");
    if (have.length === want.length && timingSafeEqual(have, want)) return { invite: list[index], index };
  }
  return null;
}

// A users row for the admin pages: its invites (and their code hashes)
// become `pendingInvites`, a count of those still open, and an old
// "basic"/"client" role reads as "user" (see roleOf).
export function adminUserView(user, now = Date.now()) {
  const view = { ...user, role: roleOf(user) };
  delete view.clientInvites;
  delete view.invitesVersion;
  if (user.clientInvites) view.pendingInvites = pendingInvites(user, now).length;
  return view;
}

// What the PT sees of an invite (never the code hash).
export const inviteView = ({ id, email, name, invitedAt, expiresAt }) => ({ id, email, name: name ?? null, invitedAt, expiresAt });

// The join link. Emailed links use APP_URL (the site's public address,
// e.g. https://f4tfonline.co.uk) — never the request's own host, which the
// sender controls. Without APP_URL there's no email; the PT gets a link
// built from the address they're using, to send themselves.
export function joinLink(base, ptUserId, code) {
  const url = new URL("/join", base);
  url.searchParams.set("pt", ptUserId);
  url.searchParams.set("code", code);
  return url.toString();
}

// Where a request came from — only for links shown back to the person who
// made it, or emailed from a local dev server (see siteBase).
export function requestOrigin(request) {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
  return host ? `${proto}://${host}` : new URL(request.url).origin;
}

// The address to put in emailed links: APP_URL, or on a local dev server
// (`next dev`) the address in use. Deployed without APP_URL: null — the
// request's host is the sender's to choose, so it's never emailed.
export function siteBase(request) {
  return appUrl() ?? (process.env.NODE_ENV === "development" ? requestOrigin(request) : null);
}

export function appUrl() {
  const value = process.env.APP_URL;
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.hostname === "localhost" ? url.origin : null;
  } catch {
    return null;
  }
}
