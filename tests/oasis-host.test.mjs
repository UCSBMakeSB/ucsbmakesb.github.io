import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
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
});
