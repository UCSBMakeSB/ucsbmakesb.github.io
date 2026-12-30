import "./support/helpers.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadBindings, transform } from "next/dist/build/swc/index.js";

await loadBindings();
const { code } = await transform(
  readFileSync(new URL("../app/apply/page.jsx", import.meta.url), "utf8"),
  {
    filename: "app/apply/page.jsx",
    jsc: {
      parser: { syntax: "ecmascript", jsx: true },
      transform: { react: { runtime: "automatic" } },
    },
    module: { type: "commonjs" },
  },
);

const fieldRenderer = ({ field }) => ({ type: "field", props: { field } });
const RECOVERY_EMAIL_COOKIE = "makesb_recovery_email";

async function renderApply(
  searchParams,
  user = null,
  recoveryEmailCookie = "gaucho@ucsb.edu",
) {
  const jsx = (type, props) => ({ type, props });
  const modules = {
    "next/image": ({ alt }) => ({ type: "img", props: { alt } }),
    "next/navigation": { redirect: (path) => { throw new Error(`redirect:${path}`); } },
    "next/headers": {
      cookies: async () => ({
        get: (name) =>
          name === RECOVERY_EMAIL_COOKIE && recoveryEmailCookie
            ? { value: recoveryEmailCookie }
            : undefined,
      }),
    },
    "../../components/application-form": {
      ApplicationForm: ({ children, ...props }) => jsx("form", { ...props, children }),
    },
    "../../components/page-layout": {
      Header: () => null,
      Footer: () => null,
    },
    "../../components/scroll-clipped-form": {
      ScrollClippedForm: ({ children }) => jsx("div", { children }),
    },
    "../../components/field-renderer": {
      default: fieldRenderer,
      formFields: [{
        type: "input",
        id: "email",
        name: "email",
        section: "primary",
      }],
    },
    "../../lib/supabase-server": {
      getSupabaseAdmin: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
      }),
      getSupabaseServer: async () => ({
        auth: { getUser: async () => ({ data: { user }, error: null }) },
      }),
    },
    "../../lib/deadline": { APPLICATION_DEADLINE: "December 1" },
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
  };
  const exports = {};
  new Function("require", "exports", code)(
    (name) => modules[name],
    exports,
  );

  const tree = await exports.default({
    searchParams: Promise.resolve(searchParams),
  });
  const find = (node, predicate) => {
    if (!node || typeof node !== "object") return null;
    if (predicate(node)) return node;
    for (const child of [node.props?.children].flat(Infinity)) {
      const found = find(child, predicate);
      if (found) return found;
    }
    return null;
  };

  return {
    emailField: find(
      tree,
      (node) =>
        node.type?.default === fieldRenderer &&
        node.props.field.name === "email",
    )?.props.field,
  };
}

test("recovery cookie prefills and locks the email field", async () => {
  const { emailField } = await renderApply({
    notice: "no_application",
  }, null, "gaucho@ucsb.edu");

  assert.equal(emailField.defaultValue, "gaucho@ucsb.edu");
  assert.equal(emailField.readOnly, true);
});

test("signed-in account email takes precedence over the recovery cookie", async () => {
  const { emailField } = await renderApply(
    {
      notice: "no_application",
    },
    { id: "user-id", email: "account@ucsb.edu" },
    "other@example.com",
  );

  assert.equal(emailField.defaultValue, "account@ucsb.edu");
  assert.equal(emailField.readOnly, true);
});

test("recovery cookie is ignored without the no_application notice", async () => {
  const { emailField } = await renderApply({
    notice: "draft_expired",
  }, null, "gaucho@ucsb.edu");

  assert.equal(emailField.defaultValue, undefined);
  assert.equal(emailField.readOnly, undefined);
});
