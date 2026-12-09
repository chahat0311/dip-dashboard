// FILE: server/test/navreet.test.js  (run by `npm test`)
// Route-level tests for sign-in (authController.js), the itinerary form (itineraryController.js) and
// the auto-check rules (autoCheck.js), using in-memory fake repositories instead of PostgreSQL.

// Tests for Navreet's stories: S7.1 (sign-in), S4.1 (itinerary form), S4.2 (auto-check).
// The routes run against in-memory fakes of the database layer, so no Postgres is needed.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { loadConfig } from '../src/authController.js';
import { createApp } from '../src/app.js';
import { runItineraryCheck, validateItinerary } from '../src/itineraryController.js';
import { autoCheck, formatWhen } from '../src/autoCheck.js';

// ---------- Fakes ----------

// In-memory stand-ins for the repositories, so route tests run without Postgres.

const ROLE_IDS = { rep: 1, committee: 2, fellow: 3, head: 4, warden: 5 };

function testConfig(overrides = {}) {
  return {
    production: false,
    clientUrl: 'http://web.test',
    corsOrigins: ['http://web.test'],
    google: { enabled: true },
    devLogin: true,
    sessionHours: 12,
    ...overrides,
  };
}

function createFakeRepos() {
  const roleCode = Object.fromEntries(Object.entries(ROLE_IDS).map(([k, v]) => [v, k]));
  const groups = new Map([
    [1, { id: 1, code: 'G01', title: 'Heritage in Jaipur' }],
    [2, { id: 2, code: 'G02', title: 'Ecology in Kochi' }],
  ]);
  const roster = new Map([
    ['rep.g01@dip.example.test', { role_id: ROLE_IDS.rep, group_id: 1 }],
    ['rep.g02@dip.example.test', { role_id: ROLE_IDS.rep, group_id: 2 }],
    ['committee1@dip.example.test', { role_id: ROLE_IDS.committee, group_id: null }],
    ['fellow1@dip.example.test', { role_id: ROLE_IDS.fellow, group_id: null }],
    ['warden@dip.example.test', { role_id: ROLE_IDS.warden, group_id: null }],
    ['head@dip.example.test', { role_id: ROLE_IDS.head, group_id: null }],
  ]);
  const users = new Map(); // id -> user
  const sessions = new Map(); // hash -> userId
  const assignments = new Set(); // `${groupId}:${userId}`
  const itineraries = [];
  const legs = new Map();
  const checks = new Map();
  const stays = new Map();
  const state = { accessLog: [], users, sessions, itineraries, assignments, constraints: [] };

  const userRow = (u) => {
    const g = groups.get(u.group_id);
    return {
      id: u.id, email: u.email, name: u.name, role: roleCode[u.role_id], group_id: u.group_id,
      group_code: g?.code ?? null, group_title: g?.title ?? null,
    };
  };

  const repos = {
    roster: {
      async findActive(email) {
        const e = roster.get(email.toLowerCase());
        return e ? { email: email.toLowerCase(), ...e } : null;
      },
    },
    users: {
      async upsertFromRoster(entry, { name, googleSub }) {
        let u = [...users.values()].find((x) => x.email === entry.email);
        if (!u) {
          u = { id: users.size + 1, email: entry.email, name: name || entry.email };
          users.set(u.id, u);
        }
        Object.assign(u, { role_id: entry.role_id, group_id: entry.group_id, google_sub: googleSub ?? u.google_sub });
        return u.id;
      },
    },
    sessions: {
      async create(id, userId) { sessions.set(id, userId); },
      async findUser(id) {
        const u = users.get(sessions.get(id));
        return u && roster.has(u.email) ? userRow(u) : null;
      },
      async remove(id) { sessions.delete(id); },
    },
    accessLog: { async record(row) { state.accessLog.push(row); } },
    groups: { async isAssigned(groupId, userId) { return assignments.has(`${groupId}:${userId}`); } },
    constraints: { async listActive() { return state.constraints; } },
    itineraries: {
      async listForGroup(groupId) {
        return itineraries.filter((i) => i.group_id === groupId).sort((a, b) => b.version - a.version);
      },
      async findById(id) { return itineraries.find((i) => i.id === id) || null; },
      async legs(id) { return legs.get(id) || []; },
      async checks(id) { return checks.get(id) || []; },
      async stays(id) { return stays.get(id) || []; },
      async submit({ groupId, legs: newLegs, stays: newStays = [] }) {
        const live = itineraries.find((i) => i.group_id === groupId && i.status !== 'Superseded');
        if (live) live.status = 'Superseded';
        const version = itineraries.filter((i) => i.group_id === groupId).length + 1;
        const itinerary = {
          id: itineraries.length + 1, group_id: groupId, version, status: 'Pending review',
          auto_check_status: 'Running', submitted_at: new Date().toISOString(), approved_at: null,
        };
        itineraries.push(itinerary);
        legs.set(itinerary.id, newLegs.map((l, i) => ({ seq: i + 1, ...l })));
        stays.set(itinerary.id, newStays.map((st, i) => ({ seq: i + 1, ...st })));
        return { itinerary };
      },
      async saveChecks(id, newChecks) {
        const it = itineraries.find((i) => i.id === id);
        if (it.auto_check_status !== 'Running') return;
        it.auto_check_status = newChecks.every((c) => c.passed) ? 'Passed' : 'Failed';
        checks.set(id, newChecks);
      },
    },
  };

  return { repos, state, roster, ROLE_IDS };
}

function makeApp({ config = testConfig(), google, now } = {}) {
  const fakes = createFakeRepos();
  const pool = { query: async () => ({ rows: [{ ok: 1, db_time: new Date() }] }) };
  const app = createApp({
    pool,
    config,
    repos: fakes.repos,
    google: google || { enabled: false },
    now: now || (() => new Date('2026-12-01T00:00:00Z')),
  });
  return { app, ...fakes };
}

// Signs in through the dev login and returns the Cookie header to send on later requests.
export async function signInAs(agent, email) {
  const res = await agent.post('/api/v1/auth/dev-login').send({ email });
  if (res.status !== 204) throw new Error(`sign-in as ${email} failed: ${res.status}`);
  return res.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
}

// A valid two-leg round trip, Pune -> Jaipur -> Pune, in January 2027.
function goodLegs() {
  return [
    {
      from_state: 'Maharashtra', from_city: 'Pune', from_station: 'Pune Jn',
      to_state: 'Rajasthan', to_city: 'Jaipur', to_station: 'Jaipur Jn',
      mode: 'train', train_no: '12991',
      depart_at: '2027-01-12T21:35:00+05:30', arrive_at: '2027-01-13T17:10:00+05:30',
    },
    {
      from_state: 'Rajasthan', from_city: 'Jaipur', from_station: 'Jaipur Jn',
      to_state: 'Maharashtra', to_city: 'Pune', to_station: 'Pune Jn',
      mode: 'train', train_no: '12992',
      depart_at: '2027-01-24T14:50:00+05:30', arrive_at: '2027-01-25T10:30:00+05:30',
    },
  ];
}

// ---------- S7.1: sign-in ----------


function fakeGoogle(profile) {
  return {
    enabled: true,
    authUrl: (state) => `https://accounts.google.test/auth?state=${state}`,
    fetchProfile: async () => profile,
  };
}

// Runs /auth/google/start, then the callback with the state Google would send back.
async function googleRoundTrip(app, { state } = {}) {
  const start = await request(app).get('/api/v1/auth/google/start');
  assert.equal(start.status, 302);
  const sentState = new URL(start.headers.location).searchParams.get('state');
  const stateCookie = start.headers['set-cookie'][0].split(';')[0];
  return request(app)
    .get(`/api/v1/auth/google/callback?code=abc&state=${state ?? sentState}`)
    .set('Cookie', stateCookie);
}

describe('Google sign-in', () => {
  test('a roster member is signed in and sent to Home', async () => {
    const { app, state } = makeApp({
      google: fakeGoogle({ sub: 'g-1', email: 'rep.g01@dip.example.test', emailVerified: true, name: 'Asha' }),
    });
    const res = await googleRoundTrip(app);
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, 'http://web.test/');
    const cookie = res.headers['set-cookie'].find((c) => c.startsWith('dip_session='));
    assert.match(cookie, /HttpOnly/);

    const me = await request(app).get('/api/v1/me').set('Cookie', cookie.split(';')[0]);
    assert.equal(me.status, 200);
    assert.equal(me.body.role, 'rep');
    assert.equal(me.body.group.code, 'G01');
    assert.equal(state.users.get(1).google_sub, 'g-1');
  });

  test('an account not on the roster goes to Account error and is logged', async () => {
    const { app, state } = makeApp({
      google: fakeGoogle({ sub: 'g-2', email: 'stranger@gmail.com', emailVerified: true, name: 'X' }),
    });
    const res = await googleRoundTrip(app);
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, 'http://web.test/account-error?reason=not_on_roster');
    assert.ok(!(res.headers['set-cookie'] || []).some((c) => c.startsWith('dip_session=')));
    assert.deepEqual(state.accessLog.map((r) => [r.email, r.reason]), [['stranger@gmail.com', 'not_on_roster']]);
  });

  test('a callback whose state does not match is refused', async () => {
    const { app } = makeApp({
      google: fakeGoogle({ sub: 'g-1', email: 'rep.g01@dip.example.test', emailVerified: true }),
    });
    const res = await googleRoundTrip(app, { state: 'forged' });
    assert.equal(res.headers.location, 'http://web.test/account-error?reason=invalid_state');
  });

  test('an unverified Google email is refused', async () => {
    const { app } = makeApp({
      google: fakeGoogle({ sub: 'g-1', email: 'rep.g01@dip.example.test', emailVerified: false }),
    });
    const res = await googleRoundTrip(app);
    assert.equal(res.headers.location, 'http://web.test/account-error?reason=email_not_verified');
  });

  test('start explains when Google is not configured', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/v1/auth/google/start');
    assert.equal(res.headers.location, 'http://web.test/account-error?reason=google_not_configured');
  });
});

describe('sessions', () => {
  test('/me without a session answers 401', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/v1/me');
    assert.equal(res.status, 401);
  });

  test('logout ends the session', async () => {
    const { app } = makeApp();
    const cookie = await signInAs(request(app), 'committee1@dip.example.test');
    assert.equal((await request(app).post('/api/v1/auth/logout').set('Cookie', cookie)).status, 204);
    assert.equal((await request(app).get('/api/v1/me').set('Cookie', cookie)).status, 401);
  });

  test('someone removed from the roster loses access straight away', async () => {
    const { app, roster } = makeApp();
    const cookie = await signInAs(request(app), 'fellow1@dip.example.test');
    roster.delete('fellow1@dip.example.test');
    assert.equal((await request(app).get('/api/v1/me').set('Cookie', cookie)).status, 401);
  });
});

describe('dev login', () => {
  test('refuses a non-roster email with 403 and logs it', async () => {
    const { app, state } = makeApp();
    const res = await request(app).post('/api/v1/auth/dev-login').send({ email: 'nobody@example.test' });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'not_on_roster');
    assert.equal(state.accessLog[0].reason, 'not_on_roster');
  });

  test('does not exist when turned off', async () => {
    const { app } = makeApp({ config: testConfig({ devLogin: false }) });
    const res = await request(app).post('/api/v1/auth/dev-login').send({ email: 'rep.g01@dip.example.test' });
    assert.equal(res.status, 404);
  });

  test('/auth/config tells the login page which options exist', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/v1/auth/config');
    assert.deepEqual(res.body, { google: false, devLogin: true, demo: false });
  });
});

// ---------- S4.1 + S4.2: validation and auto-check rules ----------


const NOW = new Date('2026-12-01T00:00:00Z');
const failures = (checks) => checks.filter((c) => !c.passed);

describe('validateItinerary (S4.1)', () => {
  test('accepts a valid itinerary and keeps only allowlisted fields', () => {
    const legs = goodLegs();
    legs[0].approved_by = 99; // a field the client must not be able to set
    const { legs: clean, errors } = validateItinerary({ legs, status: 'Approved' });
    assert.deepEqual(errors, []);
    assert.equal(clean.length, 2);
    assert.equal(clean[0].approved_by, undefined);
    assert.equal(clean[0].depart_at, '2027-01-12T16:05:00.000Z');
  });

  test('needs at least one leg', () => {
    assert.equal(validateItinerary({}).errors[0].field, 'legs');
    assert.equal(validateItinerary({ legs: [] }).errors[0].field, 'legs');
  });

  test('names every missing or wrong field', () => {
    const { errors } = validateItinerary({
      legs: [{ from_state: '', from_city: 'Pune', to_state: 'Kerala', mode: 'train', train_no: 'abc',
        depart_at: '2027-01-12T10:00:00+05:30', arrive_at: '2027-01-12T09:00:00+05:30' }],
    });
    const fields = errors.map((e) => e.field).sort();
    assert.deepEqual(fields, ['arrive_at', 'from_state', 'to_city', 'train_no']);
    assert.ok(errors.every((e) => e.leg === 1 && e.message));
  });

  test('refuses times without a time zone', () => {
    const legs = goodLegs();
    legs[0].depart_at = '2027-01-12T21:35';
    assert.equal(validateItinerary({ legs }).errors[0].field, 'depart_at');
  });
});

describe('email login settings', () => {
  test('production keeps the email login off unless DEMO_LOGIN is set', () => {
    assert.equal(loadConfig({ NODE_ENV: 'production', DEV_LOGIN: 'true' }).devLogin, false);
    const demo = loadConfig({ NODE_ENV: 'production', DEMO_LOGIN: 'true' });
    assert.equal(demo.devLogin, true);
    assert.equal(demo.demo, true);
    assert.equal(loadConfig({ DEV_LOGIN: 'true' }).devLogin, true);
    assert.equal(loadConfig({ DEV_LOGIN: 'true' }).demo, false);
  });
});

describe('autoCheck (S4.2)', () => {
  test('a good itinerary passes every rule', () => {
    const checks = autoCheck(validateItinerary({ legs: goodLegs() }).legs, { now: NOW });
    assert.deepEqual(failures(checks), []);
    assert.deepEqual(checks.map((c) => c.rule),
      ['mandatory_fields', 'future_dates', 'time_order', 'continuity', 'constraints', 'stays']);
  });

  test('stays must match the travel: arrival on the check-in day, leaving by check-out, no overlaps', () => {
    const legs = validateItinerary({ legs: goodLegs() }).legs; // arrive Jaipur 13 Jan, leave 24 Jan
    const stay = (over) => ({ name: 'Hotel Pearl', state: 'Rajasthan', city: 'Jaipur', check_in: '2027-01-13', check_out: '2027-01-24', ...over });
    assert.deepEqual(failures(autoCheck(legs, { now: NOW, stays: [stay()] })), []);
    const late = failures(autoCheck(legs, { now: NOW, stays: [stay({ check_in: '2027-01-12' })] }));
    assert.equal(late[0].field, 's1.check_in');
    assert.match(late[0].reason, /Booked from 12\/01\/2027, but you arrive in Jaipur on 13\/01\/2027/);
    assert.equal(failures(autoCheck(legs, { now: NOW, stays: [stay({ check_out: '2027-01-20' })] }))[0].field, 's1.check_out');
    assert.equal(failures(autoCheck(legs, { now: NOW, stays: [stay({ city: 'Udaipur' })] }))[0].field, 's1.city');
    const overlap = failures(autoCheck(legs, { now: NOW, stays: [stay({ check_out: '2027-01-20' }), stay({ check_in: '2027-01-19' })] }));
    assert.ok(overlap.some((c) => /Overlaps with stay 1/.test(c.reason)));
  });

  test('a train leg without stations fails and names the field', () => {
    const legs = goodLegs();
    legs[1].to_station = '';
    const [fail] = failures(autoCheck(validateItinerary({ legs }).legs, { now: NOW }));
    assert.equal(fail.rule, 'mandatory_fields');
    assert.equal(fail.field, 'to_station');
    assert.equal(fail.leg_seq, 2);
  });

  test('a departure in the past fails', () => {
    const [fail] = failures(autoCheck(validateItinerary({ legs: goodLegs() }).legs,
      { now: new Date('2027-01-20T00:00:00Z') }));
    assert.equal(fail.rule, 'future_dates');
    assert.match(fail.reason, /Leg 1: Departure 12\/01\/2027 9:35 PM is in the past/);
  });

  test('a leg that leaves before the previous one arrives fails', () => {
    const legs = goodLegs();
    legs[1].depart_at = '2027-01-13T09:00:00+05:30';
    legs[1].arrive_at = '2027-01-14T09:00:00+05:30';
    const [fail] = failures(autoCheck(validateItinerary({ legs }).legs, { now: NOW }));
    assert.equal(fail.rule, 'time_order');
    assert.equal(fail.leg_seq, 2);
  });

  test('a leg that starts somewhere else fails continuity', () => {
    const legs = goodLegs();
    legs[1].from_city = 'Udaipur';
    const [fail] = failures(autoCheck(validateItinerary({ legs }).legs, { now: NOW }));
    assert.equal(fail.rule, 'continuity');
    assert.equal(fail.field, 'from_city');
  });

  test('a leg into a restricted region during its dates fails', () => {
    const constraints = [{ state: 'Rajasthan', city: null, start_date: '2027-01-10', end_date: '2027-01-15', reason: 'Elections' }];
    const fails = failures(autoCheck(validateItinerary({ legs: goodLegs() }).legs, { now: NOW, constraints }));
    assert.equal(fails.length, 1);
    assert.equal(fails[0].rule, 'constraints');
    assert.match(fails[0].reason, /Rajasthan is restricted from 10\/01\/2027 to 15\/01\/2027 \(Elections\)/);
  });

  test('a constraint for other dates or another city does not fail', () => {
    const constraints = [
      { state: 'Rajasthan', city: null, start_date: '2027-02-01', end_date: '2027-02-10' },
      { state: 'Rajasthan', city: 'Udaipur', start_date: '2027-01-01', end_date: '2027-01-31' },
    ];
    const checks = autoCheck(validateItinerary({ legs: goodLegs() }).legs, { now: NOW, constraints });
    assert.deepEqual(failures(checks), []);
  });

  test('formats dates as dd/mm/yyyy and 12-hour time in India time', () => {
    assert.equal(formatWhen('2027-01-12T16:05:00Z'), '12/01/2027 9:35 PM');
  });
});

// ---------- S4.1 + S4.2: through the API ----------


describe('POST /groups/:gid/itineraries', () => {
  test('a rep submits for their own group: Pending review, checks returned (happy path)', async () => {
    const { app } = makeApp();
    const cookie = await signInAs(request(app), 'rep.g01@dip.example.test');
    const res = await request(app).post('/api/v1/groups/1/itineraries').set('Cookie', cookie).send({ legs: goodLegs() });
    assert.equal(res.status, 201);
    assert.equal(res.body.itinerary.status, 'Pending review');
    assert.equal(res.body.itinerary.version, 1);
    assert.equal(res.body.itinerary.auto_check_status, 'Passed');
    assert.equal(res.body.legs.length, 2);
    assert.ok(res.body.auto_checks.length >= 5);
  });

  test('a failed auto-check is still saved, with a reason that names the field', async () => {
    const { app } = makeApp();
    const cookie = await signInAs(request(app), 'rep.g01@dip.example.test');
    const legs = goodLegs();
    legs[1].from_city = 'Udaipur';
    const res = await request(app).post('/api/v1/groups/1/itineraries').set('Cookie', cookie).send({ legs });
    assert.equal(res.status, 201);
    assert.equal(res.body.itinerary.auto_check_status, 'Failed');
    const fail = res.body.auto_checks.find((c) => !c.passed);
    assert.equal(fail.field, 'from_city');
    assert.equal(fail.leg_seq, 2);
  });

  test('after a failed check the rep can fix it straight away; the old version is superseded', async () => {
    const { app, state } = makeApp();
    const cookie = await signInAs(request(app), 'rep.g01@dip.example.test');
    const past = goodLegs();
    past[0].depart_at = '2026-11-20T10:00:00+05:30';
    await request(app).post('/api/v1/groups/1/itineraries').set('Cookie', cookie).send({ legs: past });
    const res = await request(app).post('/api/v1/groups/1/itineraries').set('Cookie', cookie).send({ legs: goodLegs() });
    assert.equal(res.body.itinerary.version, 2);
    assert.deepEqual(state.itineraries.map((i) => i.status), ['Superseded', 'Pending review']);
  });

  test('a locked itinerary refuses changes but accepts a leg added at the end', async () => {
    const { app, state } = makeApp();
    const cookie = await signInAs(request(app), 'rep.g01@dip.example.test');
    await request(app).post('/api/v1/groups/1/itineraries').set('Cookie', cookie).send({ legs: goodLegs() });
    state.itineraries[0].status = 'Approved';
    const changed = goodLegs();
    changed[1].train_no = '12993';
    const refused = await request(app).post('/api/v1/groups/1/itineraries').set('Cookie', cookie).send({ legs: changed });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error.code, 'locked');
    const sameAgain = await request(app).post('/api/v1/groups/1/itineraries').set('Cookie', cookie).send({ legs: goodLegs() });
    assert.equal(sameAgain.status, 409);
    const extra = {
      from_state: 'Maharashtra', from_city: 'Pune', from_station: 'Pune Jn', to_state: 'Goa', to_city: 'Panaji',
      to_station: 'Madgaon Jn', mode: 'train', train_no: '10103', depart_at: '2027-01-26T07:10:00+05:30', arrive_at: '2027-01-26T18:45:00+05:30',
    };
    const added = await request(app).post('/api/v1/groups/1/itineraries').set('Cookie', cookie).send({ legs: [...goodLegs(), extra] });
    assert.equal(added.status, 201);
    assert.equal(added.body.itinerary.status, 'Pending review');
    assert.equal(added.body.legs.length, 3);
  });

  test('invalid input answers 422 with a message per field and saves nothing', async () => {
    const { app, state } = makeApp();
    const cookie = await signInAs(request(app), 'rep.g01@dip.example.test');
    const legs = goodLegs();
    delete legs[0].to_city;
    const res = await request(app).post('/api/v1/groups/1/itineraries').set('Cookie', cookie).send({ legs });
    assert.equal(res.status, 422);
    assert.deepEqual(res.body.error.fields, [{ leg: 1, field: 'to_city', message: 'To city is required.' }]);
    assert.equal(state.itineraries.length, 0);
  });

  test('a rep cannot submit for another group (404, nothing revealed)', async () => {
    const { app } = makeApp();
    const cookie = await signInAs(request(app), 'rep.g01@dip.example.test');
    const res = await request(app).post('/api/v1/groups/2/itineraries').set('Cookie', cookie).send({ legs: goodLegs() });
    assert.equal(res.status, 404);
  });

  test('a committee member cannot submit: Access denied and logged (wrong role)', async () => {
    const { app, state } = makeApp();
    const cookie = await signInAs(request(app), 'committee1@dip.example.test');
    const res = await request(app).post('/api/v1/groups/1/itineraries').set('Cookie', cookie).send({ legs: goodLegs() });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'access_denied');
    assert.equal(state.accessLog.at(-1).reason, 'role_scope');
  });

  test('not signed in answers 401', async () => {
    const { app } = makeApp();
    const res = await request(app).post('/api/v1/groups/1/itineraries').send({ legs: goodLegs() });
    assert.equal(res.status, 401);
  });
});

describe('W1: auto-check job', () => {
  test('starts as Running and stores its result once, even if the job runs twice', async () => {
    const { repos, state } = createFakeRepos();
    const { itinerary } = await repos.itineraries.submit({ groupId: 1, legs: goodLegs() });
    assert.equal(itinerary.auto_check_status, 'Running');
    await runItineraryCheck(repos, itinerary.id, new Date('2026-12-01T00:00:00Z'));
    await runItineraryCheck(repos, itinerary.id, new Date('2027-06-01T00:00:00Z')); // would fail if it ran again
    assert.equal(state.itineraries[0].auto_check_status, 'Passed');
  });
});

describe('reading itineraries', () => {
  async function submitted() {
    const ctx = makeApp();
    const rep = await signInAs(request(ctx.app), 'rep.g01@dip.example.test');
    await request(ctx.app).post('/api/v1/groups/1/itineraries').set('Cookie', rep).send({ legs: goodLegs() });
    return { ...ctx, rep };
  }

  test('the rep sees their versions, one itinerary and its checks', async () => {
    const { app, rep } = await submitted();
    const list = await request(app).get('/api/v1/groups/1/itineraries').set('Cookie', rep);
    assert.equal(list.body.items.length, 1);
    const one = await request(app).get('/api/v1/itineraries/1').set('Cookie', rep);
    assert.equal(one.body.legs.length, 2);
    const checks = await request(app).get('/api/v1/itineraries/1/auto-checks').set('Cookie', rep);
    assert.ok(checks.body.every((c) => c.passed));
  });

  test('another group\'s rep gets 404', async () => {
    const { app } = await submitted();
    const other = await signInAs(request(app), 'rep.g02@dip.example.test');
    assert.equal((await request(app).get('/api/v1/itineraries/1').set('Cookie', other)).status, 404);
  });

  test('an assigned committee member can read; an unassigned one gets 404', async () => {
    const { app, state } = await submitted();
    const member = await signInAs(request(app), 'committee1@dip.example.test');
    assert.equal((await request(app).get('/api/v1/itineraries/1').set('Cookie', member)).status, 404);
    const memberId = [...state.users.values()].find((u) => u.email === 'committee1@dip.example.test').id;
    state.assignments.add(`1:${memberId}`);
    assert.equal((await request(app).get('/api/v1/itineraries/1').set('Cookie', member)).status, 200);
  });

  test('Fellows cannot read itineraries any more', async () => {
    const { app, state } = await submitted();
    const fellow = await signInAs(request(app), 'fellow1@dip.example.test');
    const fellowId = [...state.users.values()].find((u) => u.email === 'fellow1@dip.example.test').id;
    state.assignments.add(`1:${fellowId}`);
    assert.equal((await request(app).get('/api/v1/itineraries/1').set('Cookie', fellow)).status, 404);
  });

  test('an old warden account sees nothing (wardens are not users any more)', async () => {
    const { app } = await submitted();
    const warden = await signInAs(request(app), 'warden@dip.example.test');
    assert.equal((await request(app).get('/api/v1/groups/1/itineraries').set('Cookie', warden)).status, 404);
  });
});
