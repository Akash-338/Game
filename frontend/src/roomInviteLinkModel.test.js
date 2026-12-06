import { describe, expect, test } from "vitest";
import { buildRoomAccessLinks, parseRoomAccessFragment, resolveRoomResumeCredentials } from "./roomInviteLinkModel.js";

describe("room invite links", () => {
  test("builds reusable guest and private host links with fragment-only credentials", () => {
    const links = buildRoomAccessLinks("https://game.example", { hostToken: "host_secret", inviteToken: "guest_secret" });
    expect(links).toEqual({
      guest: "https://game.example/#join=guest_secret",
      hostRecovery: "https://game.example/#host=host_secret&invite=guest_secret"
    });
    expect(new URL(links.guest).pathname).toBe("/");
  });

  test("parses guest and host fragments and ignores absent credentials", () => {
    expect(parseRoomAccessFragment("#join=guest_secret")).toEqual({ joinToken: "guest_secret", hostToken: "", inviteToken: "" });
    expect(parseRoomAccessFragment("#host=host_secret&invite=guest_secret")).toEqual({ joinToken: "", hostToken: "host_secret", inviteToken: "guest_secret" });
    expect(parseRoomAccessFragment("")).toEqual({ joinToken: "", hostToken: "", inviteToken: "" });
  });

  test("honors an opened guest invite before saved host or player sessions", () => {
    const savedHost = { role: "host", hostToken: "saved-host" };
    expect(resolveRoomResumeCredentials(parseRoomAccessFragment("#join=guest"), savedHost)).toEqual({ hostToken: "", playerSessionToken: "" });
    expect(resolveRoomResumeCredentials(parseRoomAccessFragment(""), savedHost)).toEqual({ hostToken: "saved-host", playerSessionToken: "" });
    expect(resolveRoomResumeCredentials(parseRoomAccessFragment(""), { role: "player", sessionToken: "saved-player" })).toEqual({ hostToken: "", playerSessionToken: "saved-player" });
  });
});
