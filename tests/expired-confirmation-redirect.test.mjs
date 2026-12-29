import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadBindings, transform } from "next/dist/build/swc/index.js";

await loadBindings();
const source = readFileSync(
  new URL("../components/expired-confirmation-redirect.jsx", import.meta.url),
  "utf8",
);
const { code } = await transform(source, {
  filename: "expired-confirmation-redirect.jsx",
  jsc: { parser: { syntax: "ecmascript", jsx: true } },
  module: { type: "commonjs" },
});

function run({ search = "", hash = "" } = {}) {
  let redirected = null;
  const effects = [];
  const modules = {
    react: { useEffect: (effect) => effects.push(effect) },
  };
  const exports = {};
  const window = {
    location: {
      search,
      hash,
      replace: (url) => {
        redirected = url;
      },
    },
  };
  new Function("require", "exports", "window", code)(
    (name) => modules[name],
    exports,
    window,
  );
  exports.ExpiredConfirmationRedirect();
  effects.forEach((effect) => effect());
  return redirected;
}

test("routes expired confirmation query errors to same-origin recovery", () => {
  assert.equal(
    run({
      search:
        "?error=access_denied&error_code=otp_expired&error_description=invalid",
    }),
    "/auth/recover?notice=link_expired",
  );
});

test("routes expired confirmation fragment errors to same-origin recovery", () => {
  assert.equal(
    run({ hash: "#error=access_denied&error_code=otp_expired" }),
    "/auth/recover?notice=link_expired",
  );
});

test("does not redirect when the URL has no expired-link error", () => {
  assert.equal(run({ search: "?source=homepage" }), null);
});
