import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadBindings, transform } from "next/dist/build/swc/index.js";

await loadBindings();
const { code } = await transform(
  readFileSync(new URL("../app/login/page.jsx", import.meta.url), "utf8"),
  {
    filename: "app/login/page.jsx",
    jsc: {
      parser: { syntax: "ecmascript", jsx: true },
      transform: { react: { runtime: "automatic" } },
    },
    module: { type: "commonjs" },
  },
);

async function renderLogin(searchParams, recoveryEmail) {
  const jsx = (type, props) => ({ type, props });
  const modules = {
    "next/headers": {
      cookies: async () => ({
        get: (name) =>
          name === "makesb_recovery_email" && recoveryEmail
            ? { value: recoveryEmail }
            : undefined,
      }),
    },
    "./login-client": ({ initialEmail }) => jsx("login-client", { initialEmail }),
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
  };
  const exports = {};
  new Function("require", "exports", code)(
    (name) => modules[name],
    exports,
  );

  return exports.default({ searchParams: Promise.resolve(searchParams) });
}

test("login server-renders the recovery email only for the application-link notice", async () => {
  const tree = await renderLogin(
    { notice: "application_link" },
    "gaucho@ucsb.edu",
  );

  assert.equal(tree.props.initialEmail, "gaucho@ucsb.edu");
});

test("login ignores the recovery email cookie for all other notices", async () => {
  const tree = await renderLogin({ notice: "confirm_link" }, "gaucho@ucsb.edu");

  assert.equal(tree.props.initialEmail, "");
});

test("login does not prefill an invalid recovery email", async () => {
  const tree = await renderLogin(
    { notice: "application_link" },
    "not-an-email",
  );

  assert.equal(tree.props.initialEmail, "");
});
