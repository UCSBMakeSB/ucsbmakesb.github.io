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
async function run(path, {
  state,
  auth,
  props = {},
  hash = '',
  search = '',
  submit = true,
  clickButtonText = null,
  fetchResponse = { code: 'draft_ready' },
  fetchStatus = 200,
}) {
  const { code } = await transform(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    filename: path,
    jsc: { parser: { syntax: 'ecmascript', jsx: true }, transform: { react: { runtime: 'automatic' } } },
    module: { type: 'commonjs' },
  });
  let next = 0;
  let redirected = null;
  const effects = [];
  const fetchCalls = [];
  const jsx = (type, props) => ({ type, props });
  const supabase = { getSupabaseBrowser: () => ({ auth }) };
  const modules = {
    react: {
      useEffect: (effect) => { effects.push(effect); },
      useRef: (current) => ({ current }),
      useState: () => { const i = next++; return [state[i], (value) => { state[i] = value; }]; },
    },
    'next/link': ({ href, children }) => jsx('a', { href, children }),
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    '../../lib/supabase-browser': supabase,
    '../../../lib/supabase-browser': supabase,
    '../../lib/password-policy.js': passwordPolicy,
  };
  const window = { location: { search, hash, origin: 'https://example.com', replace: (url) => { redirected = url; } } };
  let fetchResponseIndex = 0;
  const fetch = async (...args) => {
    fetchCalls.push(args);
    const responseBody = Array.isArray(fetchResponse)
      ? fetchResponse[Math.min(fetchResponseIndex++, fetchResponse.length - 1)]
      : fetchResponse;
    return Response.json(responseBody, { status: fetchStatus });
  };
  const exports = {};
  new Function('require', 'exports', 'window', 'fetch', code)((name) => modules[name], exports, window, fetch);
  let tree = exports.default(props);
  const find = (node, predicate) => {
    if (!node || typeof node !== 'object') return null;
    if (predicate(node)) return node;
    for (const child of [node.props?.children].flat(Infinity)) {
      const found = find(child, predicate);
      if (found) return found;
    }
    return null;
  };

  if (submit) {
    const form = find(tree, (node) => node.type === 'form');
    await form.props.onSubmit({ preventDefault() {} });
  } else {
    effects.forEach((effect) => effect());
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  if (clickButtonText) {
    next = 0;
    tree = exports.default(props);
    const button = find(
      tree,
      (node) =>
        node.type === 'button' &&
        node.props.className === 'auth-text-button',
    );
    assert.ok(button, `button "${clickButtonText}" should be rendered`);
    await button.props.onClick();
  }

  next = 0;
  tree = exports.default(props);
  return { text: JSON.stringify(state), view: JSON.stringify(tree), redirected, fetchCalls };
}

const signIn = (code) => run('../app/login/login-client.jsx', {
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
    auth: {
      signUp: async () => ({ data: { user: { identities: [] }, session: null }, error: null }),
      signInWithPassword: async () => ({
        data: { session: null },
        error: { code: 'invalid_credentials' },
      }),
    },
  });
  assert.match(text, /An account already exists for this email\. Sign in and we'll add your saved application to it\./);
  assert.doesNotMatch(text, /Check your email/);
});

test('sign up automatically signs in matching credentials for an existing account', async () => {
  const password = 'Correct-Horse-9!';
  let credentials;
  const { redirected } = await run('../app/auth/page.jsx', {
    state: ['a@example.com', 'a@example.com', password, password, 'idle', 'signed-out', ''],
    auth: {
      signUp: async () => ({ data: { user: { identities: [] }, session: null }, error: null }),
      signInWithPassword: async (input) => {
        credentials = input;
        return { data: { session: { access_token: 'test' } }, error: null };
      },
    },
  });
  assert.deepEqual(credentials, { email: 'a@example.com', password });
  assert.equal(redirected, '/portal?notice=from_auth&linked=1');
});

test('signup preflight automatically signs in valid credentials for existing portal accounts', async () => {
  const password = 'Correct-Horse-9!';
  for (const code of ['application_exists', 'no_application']) {
    let signedIn = false;
    const { redirected } = await run('../app/auth/page.jsx', {
      state: ['a@example.com', 'a@example.com', password, password, 'idle', 'signed-out', ''],
      auth: {
        signInWithPassword: async () => {
          signedIn = true;
          return { data: { session: { access_token: 'test' } }, error: null };
        },
      },
      fetchResponse: { code },
    });
    assert.equal(signedIn, true);
    assert.equal(redirected, '/portal?notice=from_auth');
  }
});

test('normal sign-in notifies when it linked an application', async () => {
  const { redirected } = await run('../app/login/login-client.jsx', {
    state: ['gaucho@ucsb.edu', 'password', false, 'idle', ''],
    auth: {
      signInWithPassword: async () => ({
        data: { session: { access_token: 'test' } },
        error: null,
      }),
    },
  });
  assert.equal(redirected, '/portal?notice=link');
});

test('normal sign-in needs no welcome notice when it did not link an application', async () => {
  const { redirected } = await run('../app/login/login-client.jsx', {
    state: ['gaucho@ucsb.edu', 'password', false, 'idle', ''],
    auth: {
      signInWithPassword: async () => ({
        data: { session: { access_token: 'test' } },
        error: null,
      }),
    },
    fetchStatus: 404,
  });
  assert.equal(redirected, '/portal');
});

test('login offers recovery below the forgot-password control', async () => {
  const { view } = await run('../app/login/login-client.jsx', {
    state: ['', '', false, 'idle', ''],
    auth: {
      getUser: async () => ({ data: { user: null } }),
    },
    submit: false,
  });

  assert.match(view, /Need to recover your application or request a new confirmation link/);
  assert.match(view, /Recover your Application/);
  assert.match(view, /href":"\/auth\/recover"/);
  assert.ok(
    view.indexOf('Forgot your password?') <
      view.indexOf('Need to recover your application'),
  );
});

test('login explains that signing in links the recovered application', async () => {
  const { view } = await run('../app/login/login-client.jsx', {
    state: ['gaucho@ucsb.edu', '', false, 'idle', ''],
    props: { initialEmail: 'gaucho@ucsb.edu' },
    auth: {},
    search: '?notice=application_link',
    submit: false,
  });

  assert.match(view, /To link your application, sign in to your account\./);
  assert.match(view, /value":"gaucho@ucsb\.edu"/);
  assert.match(view, /readOnly":true/);
});

test('login leaves the email editable when no recovery email cookie is available', async () => {
  const { view } = await run('../app/login/login-client.jsx', {
    state: ['', '', false, 'idle', ''],
    auth: {},
    search: '?notice=application_link',
    submit: false,
    fetchResponse: { email: null },
  });

  assert.doesNotMatch(view, /readOnly":true/);
});

test('a re-sent confirmation link that worked goes to sign in, not to an error', async () => {
  const { redirected } = await run('../app/auth/recover/page.jsx', {
    state: ['', 'loading', '', null], auth: {}, hash: '#access_token=test&type=signup', submit: false,
  });
  assert.equal(redirected, '/login?notice=confirm_link');
});

test('a signed-in user without an application is routed from recovery to apply', async () => {
  const { redirected, fetchCalls } = await run('../app/auth/recover/page.jsx', {
    state: ['', 'loading', '', null, false],
    auth: {
      getUser: async () => ({
        data: { user: { email: 'gaucho@ucsb.edu' } },
      }),
    },
    submit: false,
    fetchResponse: {
      code: 'no_application',
      redirectTo: '/apply?notice=no_application',
    },
  });
  assert.equal(redirected, '/apply?notice=no_application');
  assert.equal(fetchCalls[0][0], '/api/auth/recover');
  assert.equal(fetchCalls[0][1].method, 'GET');
});

test('a signed-in confirmed user with a draft continues through draft claiming', async () => {
  const { redirected } = await run('../app/auth/recover/page.jsx', {
    state: ['', 'loading', '', null, false],
    auth: {
      getUser: async () => ({
        data: {
          user: {
            email: 'gaucho@ucsb.edu',
            email_confirmed_at: '2026-12-29T00:00:00.000Z',
          },
        },
      }),
    },
    submit: false,
    fetchResponse: {
      code: 'draft_ready',
      redirectTo: '/api/apply/claim-draft?next=/portal/profile',
    },
  });

  assert.equal(
    redirected,
    '/api/apply/claim-draft?next=/portal/profile',
  );
});

test('a signed-in user with an active unconfirmed draft sees the email status', async () => {
  const { redirected, fetchCalls, text, view } = await run('../app/auth/recover/page.jsx', {
    state: ['', 'loading', '', null, false],
    auth: {
      getUser: async () => ({
        data: { user: { email: 'gaucho@ucsb.edu' } },
      }),
    },
    submit: false,
    fetchResponse: { code: 'draft_active' },
  });

  assert.equal(redirected, null);
  assert.match(view, /The confirmation email you already received is still valid/);
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0][1].method, 'GET');
  assert.match(text, /gaucho@ucsb\.edu/);
  assert.match(text, /draft_active/);
});

test('a signed-in user can explicitly request a new email for an active draft', async () => {
  const { fetchCalls, view } = await run('../app/auth/recover/page.jsx', {
    state: ['', 'loading', '', null, false],
    auth: {
      getUser: async () => ({
        data: { user: { email: 'gaucho@ucsb.edu' } },
      }),
    },
    submit: false,
    clickButtonText: 'Send a new confirmation email',
    fetchResponse: [
      { code: 'draft_active' },
      { code: 'draft_active' },
    ],
  });

  assert.match(view, /A new confirmation email has been sent/);
  assert.equal(fetchCalls.length, 2);
  assert.equal(fetchCalls[0][1].method, 'GET');
  assert.equal(fetchCalls[1][1].method, 'POST');
  assert.deepEqual(JSON.parse(fetchCalls[1][1].body), {
    email: 'gaucho@ucsb.edu',
    resendConfirmation: true,
  });
});

test('a signed-out active draft shows the existing email message without resending', async () => {
  const { fetchCalls, view } = await run('../app/auth/recover/page.jsx', {
    state: ['gaucho@ucsb.edu', 'idle', '', null, false],
    auth: { getUser: async () => ({ data: { user: null } }) },
    fetchResponse: {
      code: 'draft_active',
      expiresAt: '2027-01-05T08:36:30.039Z',
    },
  });

  assert.equal(fetchCalls.length, 1);
  assert.deepEqual(JSON.parse(fetchCalls[0][1].body), {
    email: 'gaucho@ucsb.edu',
  });
  assert.match(view, /The confirmation email you already received is still valid/);
  assert.match(view, /Send a new confirmation email/);
});

test('a signed-out user can request a new email from the active-draft status', async () => {
  const { fetchCalls } = await run('../app/auth/recover/page.jsx', {
    state: [
      'gaucho@ucsb.edu',
      'success',
      '',
      { code: 'draft_active' },
      false,
    ],
    auth: {
      getUser: async () => ({ data: { user: null } }),
    },
    submit: false,
    clickButtonText: 'Send a new confirmation email',
    fetchResponse: { code: 'draft_active' },
  });

  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0][1].method, 'POST');
  assert.deepEqual(JSON.parse(fetchCalls[0][1].body), {
    email: 'gaucho@ucsb.edu',
    resendConfirmation: true,
  });
});

test('a signed-in user with an expired draft requests a renewed confirmation email', async () => {
  const { redirected, fetchCalls, text } = await run('../app/auth/recover/page.jsx', {
    state: ['', 'loading', '', null, false],
    auth: {
      getUser: async () => ({
        data: { user: { email: 'gaucho@ucsb.edu' } },
      }),
    },
    submit: false,
    fetchResponse: { code: 'draft_expired' },
  });

  assert.equal(redirected, null);
  assert.equal(fetchCalls.length, 2);
  assert.equal(fetchCalls[0][1].method, 'GET');
  assert.equal(fetchCalls[1][1].method, 'POST');
  assert.deepEqual(JSON.parse(fetchCalls[1][1].body), {
    email: 'gaucho@ucsb.edu',
  });
  assert.match(text, /draft_expired/);
});

test('a signed-out user stays on recovery and does not run the signed-in check', async () => {
  const { redirected, fetchCalls } = await run('../app/auth/recover/page.jsx', {
    state: ['', 'loading', '', null, false],
    auth: { getUser: async () => ({ data: { user: null } }) },
    submit: false,
  });
  assert.equal(redirected, null);
  assert.deepEqual(fetchCalls, []);
});

test('recovery sends an existing account with no application to the apply notice', async () => {
  const { redirected } = await run('../app/auth/recover/page.jsx', {
    state: ['gaucho@ucsb.edu', 'idle', '', null, false],
    auth: {},
    fetchResponse: {
      code: 'no_application',
      redirectTo: '/apply?notice=no_application',
    },
  });
  assert.equal(redirected, '/apply?notice=no_application');
});
