import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "./routing";

const middleware = createMiddleware(routing);

function request(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost:3000${path}`, { headers });
}

describe("locale routing", () => {
  it("serves German to a browser that asks for English", () => {
    const res = middleware(request("/spielplan", { "accept-language": "en-US,en;q=0.9" }));
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-rewrite")).toContain("/de/spielplan");
  });

  it("ignores a remembered English locale cookie", () => {
    const res = middleware(request("/spielplan", { cookie: "NEXT_LOCALE=en" }));
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-rewrite")).toContain("/de/spielplan");
  });

  it("still serves English under the /en prefix and sets no locale cookie", () => {
    const res = middleware(request("/en/spielplan", { "accept-language": "de" }));
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});
