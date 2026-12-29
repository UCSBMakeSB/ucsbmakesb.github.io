import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadBindings, transform } from "next/dist/build/swc/index.js";
import nextConfig from "../next.config.js";

await loadBindings();

async function renderDashboard({ account, search = "" }) {
  const path = "../components/portal/dashboard.jsx";
  const { code } = await transform(
    readFileSync(new URL(path, import.meta.url), "utf8"),
    {
      filename: path,
      jsc: {
        parser: { syntax: "ecmascript", jsx: true },
        transform: { react: { runtime: "automatic" } },
      },
      module: { type: "commonjs" },
    },
  );

  const effects = [];
  const state = [null, null];
  let stateIndex = 0;
  const jsx = (type, props) =>
    typeof type === "function" ? type(props) : { type, props };
  const browserWindow = { location: { search } };
  const modules = {
    react: {
      useEffect: (effect) => effects.push(effect),
      useState: (initial) => {
        const index = stateIndex++;
        return [state[index] ?? initial, (value) => { state[index] = value; }];
      },
    },
    "next/image": { default: "Image" },
    "next/link": { default: "Link" },
    "./timeline": { PortalTimeline: () => null },
    "./account": { usePortalAccount: () => ({ account }) },
    "../../lib/deadline": { APPLICATION_DEADLINE: "January 1" },
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
  };
  const exports = {};
  new Function("require", "exports", "window", code)(
    (name) => modules[name],
    exports,
    browserWindow,
  );

  exports.Dashboard();
  effects[1]();
  stateIndex = 0;
  return JSON.stringify(exports.Dashboard());
}

test("dashboard alias redirects to the portal root before rendering", async () => {
  assert.deepEqual(await nextConfig.redirects(), [
    {
      source: "/portal/dashboard",
      destination: "/portal",
      permanent: false,
    },
  ]);
});

test("dashboard displays a welcome and application-link notification from the URL", async () => {
  const rendered = await renderDashboard({
    account: { firstName: "Gaucho", complete: false, applicationReviewed: false },
    search: "?notice=from_auth&linked=1",
  });

  assert.match(rendered, /portal-countdown-welcome/);
  assert.match(rendered, /portal-countdown-layout/);
  assert.ok(rendered.includes('"src":"/assets/homepage.png"'));
  assert.match(rendered, /"fill":true/);
  assert.match(rendered, /"preload":true/);
  assert.match(rendered, /Welcome Back.*Gaucho/);
  assert.match(rendered, /Your application was linked to your existing account\./);
  assert.doesNotMatch(rendered, /You already had an account, so we signed you in\./);
  assert.match(rendered, /Your application isn't finished yet\./);
  assert.match(rendered, /Finish my application/);
  assert.match(
    rendered,
    /We're excited to announce that we've finalized the event timeline below\. Scroll to see it!/,
  );
  assert.match(rendered, /portal-dashboard-message-icon-urgent/);
  assert.match(rendered, /portal-dashboard-message-icon-notice/);
  assert.match(rendered, /children":"!!!"/);
  assert.match(rendered, /portal-countdown-heading-row/);
  assert.match(rendered, /Until we make together/);
  assert.match(rendered, /January 15, 2027 · 7:00 PM Pacific/);
  assert.doesNotMatch(rendered, /portal-welcome-notice/);
  assert.doesNotMatch(rendered, /portal-closed-banner/);
  assert.ok(
    rendered.indexOf("portal-countdown-welcome") <
      rendered.indexOf("portal-countdown-row"),
  );
});

test("dashboard distinguishes sign-in from linking without duplicating welcome text", async () => {
  const existingAccount = await renderDashboard({
    account: { firstName: "Gaucho", complete: true, applicationReviewed: false },
    search: "?notice=from_auth",
  });
  assert.match(existingAccount, /You already had an account, so we signed you in\./);
  assert.doesNotMatch(existingAccount, /application was linked/);

  const linkedApplication = await renderDashboard({
    account: { firstName: "Gaucho", complete: true, applicationReviewed: false },
    search: "?notice=link",
  });
  assert.match(linkedApplication, /Your application was linked to your account\./);
});

test("dashboard shows the acceptance deadline for complete or reviewed applications", async () => {
  for (const account of [
    { complete: true, applicationReviewed: false },
    { complete: false, applicationReviewed: true },
  ]) {
    const rendered = await renderDashboard({ account });

    assert.match(rendered, /Applications are accepted until /);
    assert.match(rendered, /January 1/);
    assert.doesNotMatch(rendered, /Your application isn't finished yet\./);
    assert.doesNotMatch(rendered, /Finish my application/);
    assert.match(
      rendered,
      account.complete
        ? /portal-dashboard-message-icon-completed/
        : /portal-dashboard-message-icon-urgent/,
    );
  }
});
