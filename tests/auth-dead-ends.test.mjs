import './support/helpers.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { loadBindings, transform } from 'next/dist/build/swc/index.js';
import * as passwordPolicy from '../lib/password-policy.js';
import { DRAFT_COOKIE, formRequest, getRequest, redirectPath, validApplicationForm } from './support/helpers.mjs';
import { addDraft, addUser, db, resetDb, signInAs } from './support/fakes/db.mjs';

const draftRoute = await import('../app/api/apply/draft/route.js');
const claimRoute = await import('../app/api/apply/claim-draft/route.js');
await loadBindings();
beforeEach(resetDb);

// Runs a client page with the given state, and returns what it did.
async function run(path, { state, auth, hash = '', submit = true }) {
  const { code } = await transform(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    filename: path,
    jsc: { parser: { syntax: 'ecmascript', jsx: true }, transform: { react: { runtime: 'automatic' } } },
    module: { type: 'commonjs' },
  });
  let next = 0;
  let redirected = null;
  const effects = [];
  const jsx = (type, props) => ({ type, props });
  const supabase = { getSupabaseBrowser: () => ({ auth }) };
  const modules = {
    react: {
      useEffect: (effect) => { effects.push(effect); },
      useState: () => { const i = next++; return [state[i], (value) => { state[i] = value; }]; },
    },
    'next/link': () => null,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    '../../lib/supabase-browser': supabase,
    '../../../lib/supabase-browser': supabase,
    '../../lib/password-policy.js': passwordPolicy,
  };
  const window = { location: { search: '', hash, origin: 'https://example.com', replace: (url) => { redirected = url; } } };
  const fetch = async () => Response.json({ code: 'draft_ready' });
  const exports = {};
  new Function('require', 'exports', 'window', 'fetch', code)((name) => modules[name], exports, window, fetch);
  const tree = exports.default();
  if (submit) {
    const find = (node) => (node?.type === 'form' ? node : [node?.props?.children].flat(Infinity).filter(Boolean).map(find).find(Boolean));
    await find(tree).props.onSubmit({ preventDefault() {} });
  } else {
    effects.forEach((effect) => effect());
  }
  return { text: JSON.stringify(state), redirected };
}

const signIn = (code) => run('../app/login/page.jsx', {
  state: ['a@example.com', 'x', false, 'idle', ''],
  auth: { signInWithPassword: async () => ({ error: { code } }) },
});

test('a confirmed account whose draft expired can apply again', async () => {
  signInAs(addUser({ email: 'gaucho@ucsb.edu' }));
  addDraft({ email: 'gaucho@ucsb.edu', expiresInMs: -1000 });
  const saved = await draftRoute.POST(formRequest('/api/apply/draft', validApplicationForm()));
  assert.equal(saved.status, 201);
  const cookies = { [DRAFT_COOKIE]: saved.cookies.get(DRAFT_COOKIE).value };
  const claimed = await claimRoute.GET(getRequest('/api/apply/claim-draft?next=/portal/profile', { cookies }));
  assert.equal(redirectPath(claimed), '/portal/profile');
  assert.equal(db.tables.applications.length, 1);
});

test('sign in tells an unconfirmed account to confirm, not that the password is wrong', async () => {
  assert.match((await signIn('email_not_confirmed')).text, /isn't confirmed yet.*\/auth\/recover/);
  assert.match((await signIn('invalid_credentials')).text, /password is incorrect/);
});

test('sign up with an existing account does not promise an email that is never sent', async () => {
  const password = 'Correct-Horse-9!';
  const { text } = await run('../app/auth/page.jsx', {
    state: ['a@example.com', 'a@example.com', password, password, 'idle', 'signed-out', ''],
    auth: { signUp: async () => ({ data: { user: { identities: [] }, session: null }, error: null }) },
  });
  assert.match(text, /already exists/);
  assert.doesNotMatch(text, /Check your email/);
});

test('a re-sent confirmation link that worked goes to sign in, not to an error', async () => {
  const { redirected } = await run('../app/auth/recover/page.jsx', {
    state: ['', 'loading', '', null], auth: {}, hash: '#access_token=test&type=signup', submit: false,
  });
  assert.equal(redirected, '/login?notice=confirm_link');
});
