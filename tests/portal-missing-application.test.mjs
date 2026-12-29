import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadBindings, transform } from "next/dist/build/swc/index.js";

await loadBindings();

async function compile(path) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { code } = await transform(source, {
    filename: path,
    jsc: {
      parser: { syntax: "ecmascript", jsx: true },
      transform: { react: { runtime: "automatic" } },
    },
    module: { type: "commonjs" },
  });
  return code;
}

const navigationCode = await compile("../components/portal/navigation.jsx");
const sidebarCode = await compile("../components/portal/sidebar.jsx");

function setup({ pathname = "/portal/profile", applicationMissing = true } = {}) {
  const dialogCalls = [];
  const navigations = [];
  const dialog = {
    open: false,
    showModal() {
      this.open = true;
      dialogCalls.push("showModal");
    },
  };
  const jsx = (type, props) => ({ type, props });
  const window = {
    history: { pushState: (_state, _title, href) => navigations.push(href) },
  };
  const navigationExports = {};
  const navigationModules = {
    "next/navigation": { usePathname: () => pathname },
    "./decision-cache": { prefetchPortalDecision() {} },
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
  };
  new Function("require", "exports", "window", navigationCode)(
    (name) => navigationModules[name],
    navigationExports,
    window,
  );

  const account = {
    ApplicationMissingNotice: () => null,
    usePortalAccount: () => ({
      account: { applicationReviewed: false, complete: false },
      applicationMissing,
    }),
  };
  const sidebarModules = {
    react: {
      useEffect() {},
      useRef: () => ({ current: dialog }),
      useState: (initial) => [
        typeof initial === "function" ? initial() : initial,
        () => {},
      ],
    },
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
    "../../lib/supabase-browser": { getSupabaseBrowser: () => ({ auth: {} }) },
    "./account": account,
    "./navigation": navigationExports,
  };
  const sidebarExports = {};
  new Function("require", "exports", "window", sidebarCode)(
    (name) => sidebarModules[name],
    sidebarExports,
    window,
  );

  const tree = sidebarExports.PortalSidebar({
    pages: [
      { title: "Profile", href: "/portal/profile" },
      { title: "Application", href: "/portal/application" },
    ],
  });
  const findLink = (node, href) => {
    if (!node || typeof node !== "object") return null;
    if (
      node.type === navigationExports.PortalNavLink &&
      node.props.href === href
    ) {
      return node;
    }
    const children = Array.isArray(node.props?.children)
      ? node.props.children
      : [node.props?.children];
    for (const child of children.flat(Infinity)) {
      const match = findLink(child, href);
      if (match) return match;
    }
    return null;
  };

  return {
    dialogCalls,
    navigations,
    click(href) {
      const link = findLink(tree, href);
      const anchor = link.type(link.props);
      const event = {
        defaultPrevented: false,
        button: 0,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
      };
      anchor.props.onClick(event);
    },
  };
}

test("opens a recovery dialog and keeps the user on the current page when no application was found", () => {
  const { dialogCalls, navigations, click } = setup();

  click("/portal/application");

  assert.deepEqual(dialogCalls, ["showModal"]);
  assert.deepEqual(navigations, []);
});

test("does not open a recovery dialog when clicking the current page or when the application exists", () => {
  const missing = setup();
  missing.click("/portal/profile");
  assert.deepEqual(missing.dialogCalls, []);

  const present = setup({ applicationMissing: false });
  present.click("/portal/application");
  assert.deepEqual(present.dialogCalls, []);
});

