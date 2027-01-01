// In-memory stand-in for Supabase: tables, storage, auth users, and the
// scripted behaviour (rate limits, one-shot failures) the tests need.
//
// It enforces the same rules the real database does for the parts these
// routes rely on: unique constraints (lower(email), user_id), `ilike` wildcard
// semantics, and `maybeSingle()` erroring when more than one row matches.
import { randomUUID } from "node:crypto";

export const db = {
  tables: {
    applications: [],
    application_drafts: [],
    decisions: [],
    deadlines: [],
    participants: [],
    teams: [],
    team_codes: [],
    waitlist: [],
    reviewers: [],
  },
  storage: new Map(), // "bucket/path" -> { contentType, size }
  users: new Map(), // id -> { id, email, password, email_confirmed_at }
  accessTokens: new Map(), // access token -> auth user ID
  currentUserId: null,
  authUserError: null,
  codes: new Map(), // auth code -> { userId } | { error }
  recoveryTokens: new Map(), // token hash -> { userId, used?, error? }
  rateLimited: new Set(), // limiter names that currently deny
  failures: new Map(), // "table.op" -> error (consumed once)
  queries: [],
  calls: [], // log of side effects worth asserting on
  emailChanges: [],
  resetRequests: [],
  confirmationRequests: [],
  otpRequests: [],
  revalidated: [],
};

export function resetDb() {
  db.tables.applications.length = 0;
  db.tables.application_drafts.length = 0;
  db.tables.decisions.length = 0;
  db.tables.deadlines.length = 0;
  db.tables.deadlines.push({
    wave_id: 1,
    waitlist_deadline: null,
    admission_acceptance_deadline: null,
  });
  db.tables.participants.length = 0;
  db.tables.teams.length = 0;
  db.tables.team_codes.length = 0;
  db.tables.waitlist.length = 0;
  db.tables.reviewers.length = 0;
  db.storage.clear();
  db.users.clear();
  db.accessTokens.clear();
  db.currentUserId = null;
  db.authUserError = null;
  db.codes.clear();
  db.recoveryTokens.clear();
  db.rateLimited.clear();
  db.failures.clear();
  db.queries.length = 0;
  db.calls.length = 0;
  db.emailChanges.length = 0;
  db.resetRequests.length = 0;
  db.confirmationRequests.length = 0;
  db.otpRequests.length = 0;
  db.revalidated.length = 0;
}

export function failNext(key, error = { message: "injected failure", code: "XX000" }) {
  db.failures.set(key, error);
}

function takeFailure(key) {
  const error = db.failures.get(key);
  if (error) db.failures.delete(key);
  return error ?? null;
}

// ---------------------------------------------------------------- seeding

export function addUser({
  email,
  password = "Correct-Horse-9!",
  confirmed = true,
  id = randomUUID(),
  user_metadata = {},
} = {}) {
  const user = {
    id,
    email: email.toLowerCase(),
    password,
    email_confirmed_at: confirmed ? new Date().toISOString() : null,
    user_metadata,
  };
  db.users.set(id, user);
  return user;
}

export function addReviewer({
  id = randomUUID(),
  name = "Judge One",
  email = "judge@ucsb.edu",
  applicant_range_start = null,
  applicant_range_end = null,
  complete = false,
} = {}) {
  const reviewer = {
    id,
    name,
    email: email.toLowerCase(),
    applicant_range_start,
    applicant_range_end,
    complete,
  };
  db.tables.reviewers.push(reviewer);
  return reviewer;
}

export function addAccessToken(user, token = `access-token-${user.id}`) {
  db.accessTokens.set(token, user.id);
  return token;
}

export function signInAs(user) {
  db.currentUserId = user ? user.id : null;
}

export function applicationRow(overrides = {}) {
  return {
    complete: false,
    preferred_first_name: "Gaucho",
    last_name: "Student",
    email: "gaucho@ucsb.edu",
    mobile_number: "805-555-0100",
    emergency_contact_name: "Parent Student",
    emergency_contact_mobile_number: "805-555-0101",
    major: "computer-engineering",
    year: "junior",
    age: "20",
    country: "united-states",
    school: "ucsb",
    food_allergies: null,
    waiver_accepted: true,
    prior_hackathon_experience: false,
    resume_path: null,
    ...overrides,
  };
}

export function addApplication({ user, ...overrides } = {}) {
  const row = {
    id: randomUUID(),
    created_at: new Date().toISOString(),
    user_id: user ? user.id : null,
    ...applicationRow(user ? { email: user.email } : {}),
    ...overrides,
  };
  db.tables.applications.push(row);
  return row;
}

export function addDraft({
  email = "gaucho@ucsb.edu",
  expiresInMs = 30 * 60 * 1000,
  claimed = false,
  resumePath = null,
  payload,
  id = randomUUID(),
} = {}) {
  const row = {
    id,
    email: email.toLowerCase(),
    payload: payload ?? applicationRow({ email: email.toLowerCase() }),
    resume_path: resumePath,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + expiresInMs).toISOString(),
    claimed_at: claimed ? new Date().toISOString() : null,
  };
  db.tables.application_drafts.push(row);
  if (resumePath) db.storage.set(`resumes/${resumePath}`, { contentType: "application/pdf", size: 1 });
  return row;
}

// ------------------------------------------------------------ query builder

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Postgres LIKE semantics: % = any run, _ = any one char, backslash escapes.
function likeToRegExp(pattern) {
  let source = "^";
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === "\\" && i + 1 < pattern.length) {
      source += escapeRegExp(pattern[(i += 1)]);
    } else if (char === "%") {
      source += ".*";
    } else if (char === "_") {
      source += ".";
    } else {
      source += escapeRegExp(char);
    }
  }
  return new RegExp(`${source}$`, "is");
}

const UNIQUE_VIOLATION = {
  code: "23505",
  message: "duplicate key value violates unique constraint",
};

function violatesUnique(table, candidate, ignoreRow) {
  const rows = db.tables[table];
  if (!rows) return false;
  return rows.some((row) => {
    if (row === ignoreRow) return false;
    if (table === "applications") {
      if (row.email?.toLowerCase() === candidate.email?.toLowerCase()) return true;
      if (candidate.user_id && row.user_id === candidate.user_id) return true;
    }
    if (table === "waitlist") {
      if (row.application_id === candidate.application_id) return true;
      if (row.rank === candidate.rank) return true;
    }
    if (table === "participants") {
      if (row.id === candidate.id) return true;
      if (candidate.user_id && row.user_id === candidate.user_id) return true;
    }
    if (table === "teams" && row.id === candidate.id) return true;
    if (table === "team_codes") {
      if (row.team_id === candidate.team_id) return true;
      if (row.team_code === candidate.team_code) return true;
    }
    return false;
  });
}

class Query {
  constructor(table) {
    this.table = table;
    this.op = "select";
    this.filters = [];
    this.cols = "*";
    this.sort = null;
    this.max = null;
    this.rangeBounds = null;
    this.mode = "many";
    this.returning = false;
  }

  select(cols = "*") {
    this.cols = cols;
    if (this.op !== "select") this.returning = true;
    return this;
  }
  insert(payload) {
    this.op = "insert";
    this.payload = payload;
    return this;
  }
  update(payload) {
    this.op = "update";
    this.payload = payload;
    return this;
  }
  upsert(payload) {
    this.op = "upsert";
    this.payload = payload;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(column, value) {
    this.filters.push((row) => row[column] === value);
    return this;
  }
  neq(column, value) {
    this.filters.push((row) => row[column] !== value);
    return this;
  }
  is(column, value) {
    this.filters.push((row) => (row[column] ?? null) === value);
    return this;
  }
  not(column, operator, value) {
    if (operator !== "is") throw new Error(`Unsupported not() operator: ${operator}`);
    this.filters.push((row) => (row[column] ?? null) !== value);
    return this;
  }
  gt(column, value) {
    this.filters.push((row) => row[column] != null && new Date(row[column]) > new Date(value));
    return this;
  }
  ilike(column, pattern) {
    const regex = likeToRegExp(pattern);
    this.filters.push((row) => typeof row[column] === "string" && regex.test(row[column]));
    return this;
  }
  order(column, { ascending = true } = {}) {
    this.sort = { column, ascending };
    return this;
  }
  limit(count) {
    this.max = count;
    return this;
  }
  range(from, to) {
    this.rangeBounds = { from, to };
    return this;
  }
  maybeSingle() {
    this.mode = "maybe";
    return this;
  }
  single() {
    this.mode = "single";
    return this;
  }

  then(resolve, reject) {
    // Yield once so concurrent requests interleave like real network calls.
    return new Promise((done) => setImmediate(done))
      .then(() => this.execute())
      .then(resolve, reject);
  }

  project(row) {
    if (this.cols === "*" || !this.cols) return { ...row };
    const picked = {};
    for (const name of this.cols.split(",").map((part) => part.trim())) {
      picked[name] = row[name];
    }
    return picked;
  }

  execute() {
    db.queries.push({ table: this.table, op: this.op });
    const failure = takeFailure(`${this.table}.${this.op}`);
    if (failure) return { data: null, error: failure };

    const rows = db.tables[this.table];
    const matches = () => rows.filter((row) => this.filters.every((test) => test(row)));
    let affected;

    if (this.op === "insert") {
      affected = [];
      for (const input of Array.isArray(this.payload) ? this.payload : [this.payload]) {
        const rowDefaults =
          this.table === "participants"
            ? { accepted_at: new Date().toISOString() }
            : this.table === "waitlist"
              ? { joined_at: new Date().toISOString() }
              : {
                  id: randomUUID(),
                  created_at: new Date().toISOString(),
                  ...(this.table === "application_drafts"
                    ? {
                      expires_at: new Date(
                        Date.now() + 30 * 60 * 1000,
                      ).toISOString(),
                      claimed_at: null,
                    }
                    : { user_id: null }),
                };
        const row = {
          ...rowDefaults,
          ...structuredClone(input),
        };
        if (violatesUnique(this.table, row, null)) {
          return { data: null, error: { ...UNIQUE_VIOLATION } };
        }
        rows.push(row);
        if (this.table === "participants") {
          const waitlistIndex = db.tables.waitlist.findIndex(
            (waitlistRow) => waitlistRow.application_id === row.id,
          );
          if (waitlistIndex !== -1) db.tables.waitlist.splice(waitlistIndex, 1);
        }
        affected.push(row);
      }
    } else if (this.op === "update") {
      affected = matches();
      for (const row of affected) {
        const next = { ...row, ...structuredClone(this.payload) };
        if (violatesUnique(this.table, next, row)) {
          return { data: null, error: { ...UNIQUE_VIOLATION } };
        }
      }
      for (const row of affected) Object.assign(row, structuredClone(this.payload));
    } else if (this.op === "upsert") {
      affected = [];
      for (const input of Array.isArray(this.payload) ? this.payload : [this.payload]) {
        const existing = rows.find(
          (row) => row.application_id === input.application_id,
        );
        if (existing) {
          Object.assign(existing, structuredClone(input));
          affected.push(existing);
        } else {
          const row = structuredClone(input);
          rows.push(row);
          affected.push(row);
        }
      }
    } else if (this.op === "delete") {
      affected = matches();
      for (const row of affected) rows.splice(rows.indexOf(row), 1);
    } else {
      affected = matches();
    }

    if (this.sort) {
      const { column, ascending } = this.sort;
      affected = [...affected].sort((a, b) =>
        a[column] < b[column] ? (ascending ? -1 : 1) : a[column] > b[column] ? (ascending ? 1 : -1) : 0,
      );
    }
    if (this.rangeBounds) {
      affected = affected.slice(
        this.rangeBounds.from,
        this.rangeBounds.to + 1,
      );
    } else if (this.max != null) {
      affected = affected.slice(0, this.max);
    }

    const wantsRows = this.op === "select" || this.returning;
    if (!wantsRows) return { data: null, error: null };

    const projected = affected.map((row) => this.project(row));
    if (this.mode === "maybe") {
      if (projected.length > 1) {
        return { data: null, error: { code: "PGRST116", message: "multiple rows returned" } };
      }
      return { data: projected[0] ?? null, error: null };
    }
    if (this.mode === "single") {
      if (projected.length !== 1) {
        return { data: null, error: { code: "PGRST116", message: "expected one row" } };
      }
      return { data: projected[0], error: null };
    }
    return { data: projected, error: null };
  }
}

// ------------------------------------------------------------------ storage

function storageBucket(bucket) {
  return {
    async upload(path, body, options = {}) {
      const failure = takeFailure("storage.upload");
      if (failure) return { data: null, error: failure };
      const key = `${bucket}/${path}`;
      if (db.storage.has(key) && !options.upsert) {
        return { data: null, error: { message: "The resource already exists" } };
      }
      db.storage.set(key, { contentType: options.contentType, size: body?.byteLength ?? 0 });
      return { data: { path }, error: null };
    },
    async move(from, to) {
      const failure = takeFailure("storage.move");
      if (failure) return { data: null, error: failure };
      const source = `${bucket}/${from}`;
      if (!db.storage.has(source)) {
        return { data: null, error: { message: "Object not found" } };
      }
      const destination = `${bucket}/${to}`;
      if (db.storage.has(destination)) {
        return { data: null, error: { message: "The resource already exists" } };
      }
      db.storage.set(destination, db.storage.get(source));
      db.storage.delete(source);
      return { data: { message: "Successfully moved" }, error: null };
    },
    async remove(paths) {
      const failure = takeFailure("storage.remove");
      if (failure) return { data: null, error: failure };
      for (const path of paths) db.storage.delete(`${bucket}/${path}`);
      return { data: paths.map((name) => ({ name })), error: null };
    },
  };
}

// ------------------------------------------------------------- admin client

export function createAdminClient() {
  return {
    from: (table) => new Query(table),
    async rpc(functionName, args = {}) {
      db.queries.push({ table: functionName, op: "rpc" });
      const failure = takeFailure(`${functionName}.rpc`);
      if (failure) return { data: null, error: failure };
      if (functionName !== "leave_oasis_team") {
        return {
          data: null,
          error: { message: `Unsupported RPC: ${functionName}` },
        };
      }

      const participant = db.tables.participants.find(
        (row) => row.id === args.p_participant_id,
      );
      if (!participant?.team_id) {
        return { data: { error: "not_on_team" }, error: null };
      }

      const team = db.tables.teams.find(
        (row) => row.id === participant.team_id,
      );
      if (!team) {
        return { data: { error: "team_not_found" }, error: null };
      }
      if (team.name !== args.p_team_name) {
        return { data: { error: "team_name_mismatch" }, error: null };
      }

      const members = db.tables.participants.filter(
        (row) => row.team_id === team.id,
      );
      if (!members.length) {
        return { data: { error: "not_on_team" }, error: null };
      }
      if (members.length === 1) {
        participant.team_id = null;
        db.tables.teams.splice(db.tables.teams.indexOf(team), 1);
        for (let index = db.tables.team_codes.length - 1; index >= 0; index -= 1) {
          if (db.tables.team_codes[index].team_id === team.id) {
            db.tables.team_codes.splice(index, 1);
          }
        }
        return {
          data: { status: "disbanded", teamName: team.name },
          error: null,
        };
      }
      if (!members.some((row) => row.id === participant.id)) {
        return { data: { error: "membership_changed" }, error: null };
      }

      let newCreatorId = null;
      if (team.creator_id === participant.id) {
        const candidates = members.filter(
          (row) => row.id !== participant.id,
        );
        if (!candidates.length) {
          return {
            data: { error: "replacement_creator_not_found" },
            error: null,
          };
        }
        newCreatorId =
          candidates[Math.floor(Math.random() * candidates.length)].id;
        team.creator_id = newCreatorId;
      }

      participant.team_id = null;
      return {
        data: {
          status: "left",
          teamName: team.name,
          newCreatorId,
        },
        error: null,
      };
    },
    storage: { from: storageBucket },
    auth: {
      async getUser(token) {
        const userId = db.accessTokens.get(token);
        const user = userId ? db.users.get(userId) : null;
        return user
          ? { data: { user: publicUser(user) }, error: null }
          : { data: { user: null }, error: { message: "Invalid JWT" } };
      },
      admin: {
        async listUsers({ page = 1, perPage = 50 } = {}) {
          const users = [...db.users.values()].sort((a, b) => a.email.localeCompare(b.email));
          const start = (page - 1) * perPage;
          return {
            data: { users: users.slice(start, start + perPage).map(publicUser) },
            error: null,
          };
        },
        async updateUserById(id, attributes) {
          const failure = takeFailure("auth.admin.updateUserById");
          if (failure) return { data: null, error: failure };
          const user = db.users.get(id);
          if (!user) return { data: null, error: { message: "User not found" } };
          if (attributes.password) user.password = attributes.password;
          db.calls.push({ type: "admin.updateUserById", id, fields: Object.keys(attributes) });
          return { data: { user }, error: null };
        },
      },
    },
  };
}

export function publicUser(user) {
  return user
    ? {
        id: user.id,
        email: user.email,
        email_confirmed_at: user.email_confirmed_at,
        user_metadata: user.user_metadata,
      }
    : null;
}
