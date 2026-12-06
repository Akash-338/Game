import crypto from "node:crypto";

export function createRoomInviteToken() {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashRoomInviteToken(value) {
  const token = String(value || "").trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return "";
  return crypto.createHash("sha256").update(token).digest("hex");
}
