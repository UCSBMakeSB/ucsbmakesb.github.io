import "./support/helpers.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import { loadBindings, transform } from "next/dist/build/swc/index.js";
import * as completion from "../lib/application-completion.js";
import * as deadline from "../lib/deadline.js";
import { formRequest } from "./support/helpers.mjs";
import { addApplication, addUser, db, resetDb, signInAs } from "./support/fakes/db.mjs";

const { PATCH } = await import("../app/api/application/route.js");
await loadBindings();

async function load(path, modules, globals = {}) {
  const url = new URL(path, import.meta.url);
  const { code } = await transform(readFileSync(url, "utf8"), {
    filename: url.pathname,
    jsc: {
      parser: { syntax: "ecmascript", jsx: true },
      transform: { react: { runtime: "automatic" } },
    },
    module: { type: "commonjs" },
  });
  const exports = {};
  new Function("require", "exports", ...Object.keys(globals), code)(
    (name) => modules[name] ?? {},
    exports,
    ...Object.values(globals),
  );
  return exports;
}

const jsx = (type, props) => ({ type, props });
const jsxRuntime = { jsx, jsxs: jsx, Fragment: "fragment" };

function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!node?.props) return [];
  return [node, ...nodes(node.props.children)];
}
function text(node) {
  if (Array.isArray(node)) return node.map(text).join("");
  if (typeof node === "string" || typeof node === "number") return String(node);
  return node?.props ? text(node.props.children) : "";
}

const save = (answers) => {
  const form = new FormData();
  for (const [question, answer] of Object.entries(answers)) {
    form.set(`application_question_${question}`, answer);
  }
  return PATCH(formRequest("/api/application", form, { method: "PATCH" }));
};
const markComplete = () => {
  const form = new FormData();
  form.set("complete", "true");
  return PATCH(formRequest("/api/application", form, { method: "PATCH" }));
};

describe("saving a partial application", () => {
  let row;
  beforeEach(() => {
    resetDb();
    const user = addUser({ email: "gaucho@ucsb.edu" });
    row = addApplication({ user });
    signInAs(user);
  });

  it("saves any subset, but still refuses to complete until all four are answered", async () => {
    const saved = await save({ 1: "Because", 2: "", 3: "Soldering", 4: "  " });
    assert.equal(saved.status, 200);
    const { account } = await saved.json();
    assert.equal(account.applicationQuestion1, "Because");
    assert.equal(account.applicationQuestion2, "");
    assert.equal(row.application_question_4, null);
    assert.equal(row.complete, false);

    assert.equal((await markComplete()).status, 400);
    assert.equal(row.complete, false);

    assert.equal((await save({ 2: "A robot", 4: "Energy" })).status, 200);
    assert.equal(row.application_question_1, "Because");
    assert.equal((await markComplete()).status, 200);
    assert.equal(row.complete, true);
  });

  it("still rejects answers over the length limit", async () => {
    assert.equal((await save({ 1: "x".repeat(10001), 2: "ok" })).status, 400);
    assert.equal(row.application_question_2, undefined);
  });

  it("never leaves a complete application with a blank answer when a save races it", async () => {
    await save({ 1: "a", 2: "b", 3: "c", 4: "d" });
    const statuses = (await Promise.all([save({ 1: "" }), markComplete()])).map(
      (response) => response.status,
    );
    assert.deepEqual(statuses.sort(), [200, 409]);
    assert.ok(!row.complete || row.application_question_1);

    Object.assign(row, { complete: false, application_question_1: "a" });
    await Promise.all([markComplete(), save({ 1: "" })]);
    assert.ok(!row.complete || row.application_question_1);
  });
});

describe("application page", () => {
  // Renders the page against the real API route and the fake database.
  async function openPage(saved) {
    resetDb();
    const user = addUser({ email: "gaucho@ucsb.edu" });
    const row = addApplication({ user, resume_path: "applications/a.pdf", ...saved });
    signInAs(user);
    let account = {
      firstName: "G", lastName: "S", major: "m", year: "y", country: "c", school: "s",
      waiver: true, resume: { name: "a.pdf" }, complete: false,
    };
    for (let i = 1; i <= 8; i += 1) {
      account[`applicationQuestion${i}`] = row[`application_question_${i}`] ?? "";
    }
    const state = [];
    let slot = 0;
    const form = { values: { ...account, waiver: "on" }, valid: true, reportValidity: () => form.valid };
    class PageFormData extends FormData {
      constructor(source) {
        super();
        for (const [name, value] of Object.entries(source?.values ?? {})) {
          if (typeof value === "string") this.set(name, value);
        }
      }
    }
    const sent = [];
    const fetch = (path, init) => {
      sent.push(init.body.has("complete") ? "complete" : "save");
      return PATCH(formRequest(path, init.body, { method: init.method }));
    };
    const data = await load("../components/portal/application-data.js", {
      "../field-renderer": { formFields: [{ name: "waiver" }] },
    });
    const { default: Application } = await load(
      "../components/portal/application.jsx",
      {
        react: {
          useState(initial) {
            const i = slot++;
            if (!(i in state)) state[i] = typeof initial === "function" ? initial() : initial;
            return [state[i], (value) => { state[i] = value; }];
          },
        },
        "react/jsx-runtime": jsxRuntime,
        "next/link": { default: "a" },
        "../field-renderer": { default: "field" },
        "./account": {
          usePortalAccount: () => ({
            account,
            setAccount: (next) => { account = typeof next === "function" ? next(account) : next; },
          }),
        },
        "../../lib/deadline": deadline,
        "../../lib/application-completion": completion,
        "./application-data": data,
      },
      { fetch, FormData: PageFormData },
    );
    const render = () => { slot = 0; return Application(); };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
    const button = () =>
      nodes(render()).find((n) => n.props.className?.includes("portal-completion-button"));
    return {
      row, sent, form, button,
      text: () => text(render()),
      type(values) {
        Object.assign(form.values, values);
        nodes(render()).find((n) => n.type === "form").props.onChange({ currentTarget: form });
      },
      async save() {
        nodes(render()).find((n) => n.type === "form")
          .props.onSubmit({ preventDefault() {}, currentTarget: form });
        await settle();
      },
      async pressComplete() {
        assert.equal(button().props.disabled, false);
        button().props.onClick({ currentTarget: { form } });
        await settle();
      },
    };
  }

  it("counts answers as they are typed and saves a partial draft", async () => {
    const page = await openPage({ application_question_1: "Because" });
    assert.match(page.text(), /1 of 4 required questions answered/);
    page.type({ applicationQuestion3: "Soldering" });
    assert.match(page.text(), /2 of 4 required questions answered/);
    assert.equal(page.button().props.disabled, true);
    await page.save();
    assert.match(page.text(), /Application changes saved/);
    assert.equal(page.row.application_question_3, "Soldering");
    assert.equal(page.row.complete, false);
  });

  it("saves and completes in one press once all four are answered", async () => {
    const page = await openPage();
    page.type({
      applicationQuestion1: "a", applicationQuestion2: "b",
      applicationQuestion3: "c", applicationQuestion4: "d",
    });
    assert.equal(text(page.button()), "Save and mark as complete");
    await page.pressComplete();
    assert.deepEqual(page.sent, ["save", "complete"]);
    assert.equal(page.row.complete, true);
    assert.equal(text(page.button()), "Mark as incomplete");
  });

  it("does not complete when the save fails or the waiver is unticked", async () => {
    const page = await openPage({
      application_question_1: "a", application_question_2: "b",
      application_question_3: "c", application_question_4: "d",
    });
    page.type({ applicationQuestion1: "x".repeat(10001) });
    await page.pressComplete();
    assert.deepEqual(page.sent, ["save"]);
    assert.equal(text(page.button()), "Save and mark as complete", "the edit is still unsaved");
    page.form.valid = false;
    await page.pressComplete();
    assert.deepEqual(page.sent, ["save"]);
    assert.equal(page.row.complete, false);
  });

  it("does not let the browser block a save on a blank essay", async () => {
    const { default: FieldRenderer } = await load("../components/field-renderer.jsx", {
      "react/jsx-runtime": jsxRuntime,
    });
    const field = { type: "essay", id: "q", name: "q", label: "Q", requirement: "required" };
    const textarea = nodes(FieldRenderer({ field, portal: true })).find((n) => n.type === "textarea");
    assert.equal(textarea.props.required, undefined);
    assert.equal(textarea.props["aria-required"], true);
  });
});
