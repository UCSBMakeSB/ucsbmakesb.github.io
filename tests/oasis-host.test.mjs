import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getMainSiteHref,
  getOasisPath,
  isOasisHost,
  isProductionOasisHost,
} from "../lib/oasis-host.js";

describe("OASIS host routing", () => {
  it("recognizes the production and local OASIS hostnames with ports", () => {
    assert.equal(isOasisHost("oasis.makesb.org"), true);
    assert.equal(isOasisHost("oasis.localhost:3000"), true);
    assert.equal(isOasisHost("localhost:3000"), false);
    assert.equal(isProductionOasisHost("oasis.localhost:3000"), false);
  });

  it("uses root paths on the OASIS host and /oasis paths on the main host", () => {
    assert.equal(getOasisPath("/", "oasis.localhost:3000"), "/");
    assert.equal(getOasisPath("/team", "oasis.localhost:3000"), "/team");
    assert.equal(getOasisPath("/", "localhost:3000"), "/oasis");
    assert.equal(getOasisPath("/team", "localhost:3000"), "/oasis/team");
  });

  it("links from OASIS to the main host for account settings", () => {
    assert.equal(
      getMainSiteHref("/portal/settings", "oasis.makesb.org"),
      "https://makesb.org/portal/settings",
    );
    assert.equal(
      getMainSiteHref("/portal/settings", "oasis.localhost:3000"),
      "http://localhost:3000/portal/settings",
    );
    assert.equal(
      getMainSiteHref("/portal/settings", "localhost:3000"),
      "/portal/settings",
    );
  });
});
