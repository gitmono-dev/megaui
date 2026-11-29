import { describe, expect, it } from "vitest";

import { MegaUpstreamUnknownError } from "@megaui/engine";
import { getTranslation } from "@megaui/i18n";

import { mapMegaErrorToHttpResponse } from "@/lib/adapter/errors";

describe("system admin upstream errors", () => {
  it("maps an unknown upstream result to 504 instead of 500", () => {
    const mapped = mapMegaErrorToHttpResponse(new MegaUpstreamUnknownError("timeout"));
    expect(mapped.status).toBe(504);
    expect(mapped.body.error.code).toBe("UPSTREAM_UNKNOWN");
    expect(mapped.body.error.messageKey).toBe("errors.mega.upstreamUnknown");
    expect(mapMegaErrorToHttpResponse(new Error("boom")).status).toBe(500);
  });

  it("has paired Chinese and English messages", () => {
    const keys = [
      "lastSystemAdmin",
      "operationMismatch",
      "inProgress",
      "unknownOutcome",
      "upstreamNoChange",
      "upstreamUnknown",
      "mega2CodeAdminRequired",
      "codeAdminApiUnavailable",
      "mega2CodeAdminUnavailable",
    ] as const;
    for (const key of keys) {
      expect(getTranslation("en").errors.mega[key].length).toBeGreaterThan(0);
      expect(getTranslation("zh-CN").errors.mega[key].length).toBeGreaterThan(0);
    }
  });
});
