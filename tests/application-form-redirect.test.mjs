import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadBindings, transform } from "next/dist/build/swc/index.js";

await loadBindings();
const { code } = await transform(
  readFileSync(new URL("../components/application-form.jsx", import.meta.url), "utf8"),
  {
    filename: "components/application-form.jsx",
    jsc: {
      parser: { syntax: "ecmascript", jsx: true },
      transform: { react: { runtime: "automatic" } },
    },
    module: { type: "commonjs" },
  },
);

async function submitApplicationForm(responseBody) {
  const modules = {
    react: {
      useState: (initialValue) => [initialValue, () => {}],
    },
    "react/jsx-runtime": {
      jsx: (type, props) => ({ type, props }),
      jsxs: (type, props) => ({ type, props }),
      Fragment: "fragment",
    },
  };
  const assigned = [];
  const form = {};
  const window = { location: { assign: (path) => assigned.push(path) } };
  const fetch = async () =>
    Response.json(responseBody, { status: 201 });
  class FormData {
    constructor(source) {
      assert.equal(source, form);
    }
  }
  const exports = {};
  new Function("require", "exports", "window", "fetch", "FormData", code)(
    (name) => modules[name],
    exports,
    window,
    fetch,
    FormData,
  );

  const tree = exports.ApplicationForm({ children: "application" });
  await tree.props.onSubmit({
    preventDefault() {},
    currentTarget: form,
  });
  return assigned;
}

test("recovery application submissions can route to login with a linking notice", async () => {
  assert.deepEqual(
    await submitApplicationForm({
      ok: true,
      redirectTo: "/login?notice=application_link",
    }),
    ["/login?notice=application_link"],
  );
});

test("ordinary application submissions still route to account creation", async () => {
  assert.deepEqual(await submitApplicationForm({ ok: true }), ["/auth"]);
  assert.deepEqual(
    await submitApplicationForm({ ok: true, redirectTo: "https://example.com" }),
    ["/auth"],
  );
  assert.deepEqual(
    await submitApplicationForm({ ok: true, redirectTo: "/login?notice=other" }),
    ["/auth"],
  );
});
