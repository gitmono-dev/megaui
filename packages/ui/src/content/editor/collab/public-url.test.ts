// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";

import { resolveCollabPublicUrl } from "./public-url";

afterEach(() => { delete document.documentElement.dataset.collabUrl; });

it("uses the browser origin and external port for the gateway WebSocket", () => {
  window.location.href = "https://mega.test:8443/en/workspace";
  document.documentElement.dataset.collabUrl = "/collab";
  expect(resolveCollabPublicUrl()).toBe("wss://mega.test:8443/collab");
});

it("uses the standalone runtime URL when the collab port was reassigned", () => {
  document.documentElement.dataset.collabUrl = "ws://127.0.0.1:7102";
  expect(resolveCollabPublicUrl()).toBe("ws://127.0.0.1:7102");
});
