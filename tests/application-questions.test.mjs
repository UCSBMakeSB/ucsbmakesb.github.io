import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { APPLICATION_COMPLETION_QUESTION_FIELDS } from "../lib/application-completion.js";

// The form's labels and the server's completeness rule live in different files.
test("the questions labelled required are the ones the server requires", () => {
  const source = readFileSync(
    new URL("../components/portal/application-data.js", import.meta.url),
    "utf8",
  );
  const required = [
    ...source.matchAll(/name: "applicationQuestion(\d+)",[^}]*?requirement: "required"/g),
  ].map(([, number]) => `application_question_${number}`);
  assert.deepEqual(required, APPLICATION_COMPLETION_QUESTION_FIELDS);
});
