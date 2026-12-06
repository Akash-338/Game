export function parseRoomAccessFragment(hash = "") {
  const params = new URLSearchParams(String(hash).replace(/^#/, ""));
  return {
    joinToken: params.get("join") || "",
    hostToken: params.get("host") || "",
    inviteToken: params.get("invite") || ""
  };
}

export function resolveRoomResumeCredentials(access, savedSession) {
  const hasGuestInvite = Boolean(access?.joinToken);
  const hostToken = access?.hostToken || (!hasGuestInvite && savedSession?.role === "host" ? savedSession.hostToken : "");
  const playerSessionToken = !hasGuestInvite && !hostToken && savedSession?.role === "player" ? savedSession.sessionToken : "";
  return { hostToken, playerSessionToken };
}

export function buildRoomAccessLinks(origin, { hostToken, inviteToken }) {
  if (!hostToken || !inviteToken) return null;
  const base = new URL("/", origin);
  const guest = new URL(base);
  guest.hash = new URLSearchParams({ join: inviteToken }).toString();
  const host = new URL(base);
  host.hash = new URLSearchParams({ host: hostToken, invite: inviteToken }).toString();
  return { guest: guest.href, hostRecovery: host.href };
}

export function clearRoomAccessFragment() {
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`);
}
