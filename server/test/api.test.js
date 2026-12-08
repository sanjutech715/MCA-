const assert = require('assert');
const http = require('http');

process.env.PG_MEMORY = '1';
process.env.JWT_SECRET = 'test-secret-key-mca-grand-chess-2026';
process.env.ADMIN_USER = 'admin';
process.env.ADMIN_PASS = 'TestAdmin@2026';
process.env.DISABLE_RATE_LIMIT = '1';
process.env.PORT = '0';

const { initDb, query, closeDb } = require('../db');
const { generatePairings } = require('../pairing');
const { sanitizePhotoUrl, csvFormulaSafe, parseCsvLine } = require('../helpers');
const { createApp } = require('../index');

function req(port, method, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const ct = res.headers['content-type'] || '';
          const parsed = ct.includes('application/json') ? JSON.parse(buf.toString('utf8')) : buf;
          resolve({ status: res.statusCode, headers: res.headers, body: parsed });
        });
      }
    );
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

async function runTests() {
  console.log('1. Testing helpers (security sanitization, CSV safety, parsing)...');
  assert.strictEqual(sanitizePhotoUrl('https://example.com/p.png'), 'https://example.com/p.png');
  assert.strictEqual(sanitizePhotoUrl('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
  assert.throws(() => sanitizePhotoUrl('javascript:alert(1)'));
  assert.throws(() => sanitizePhotoUrl('data:image/svg+xml;base64,PHN2Zz4='));
  assert.strictEqual(csvFormulaSafe('=CMD()'), `"'=CMD()"`);
  assert.strictEqual(csvFormulaSafe('+1+1'), `"'+1+1"`);
  assert.deepStrictEqual(parseCsvLine('"Nair, Priya",MCA26A01,A'), ['Nair, Priya', 'MCA26A01', 'A']);

  console.log('2. Testing fair pairing algorithm for 124 and 125 players...');
  const mkPlayers = (aCount, bCount) => [
    ...Array.from({ length: aCount }, (_, i) => ({ id: i + 1, section: 'A', bye_used: false })),
    ...Array.from({ length: bCount }, (_, i) => ({ id: aCount + i + 1, section: 'B', bye_used: false })),
  ];

  const p124 = generatePairings(mkPlayers(62, 62), true);
  assert.strictEqual(p124.pairs.length, 62);
  assert.strictEqual(p124.bye, null);
  assert.strictEqual(p124.pairs.filter((p) => p.white.section !== p.black.section).length, 62);

  const p124Replay = generatePairings(mkPlayers(62, 62), true, p124.seed);
  assert.deepStrictEqual(
    p124.pairs.map((x) => [x.white.id, x.black.id]),
    p124Replay.pairs.map((x) => [x.white.id, x.black.id])
  );

  const p125 = generatePairings(mkPlayers(62, 63), true);
  assert.strictEqual(p125.pairs.length, 62);
  assert.ok(p125.bye !== null);

  let sim = mkPlayers(62, 62);
  const roundSizes = [];
  let rNo = 1;
  while (sim.length > 1) {
    roundSizes.push(sim.length);
    const res = generatePairings(sim, rNo === 1);
    const winners = res.pairs.map((pair, idx) => (idx % 2 === 0 ? pair.white : pair.black));
    if (res.bye) {
      assert.strictEqual(res.bye.bye_used, false);
      winners.push({ ...res.bye, bye_used: true });
    }
    sim = winners;
    rNo++;
  }
  assert.deepStrictEqual(roundSizes, [124, 62, 31, 16, 8, 4, 2]);
  console.log('   Pairing tests passed:', roundSizes.join(' -> ') + ' -> 1');

  console.log('3. Booting API server with PGlite...');
  await initDb();
  const bcrypt = require('bcryptjs');
  await query(
    "INSERT INTO admin_users(username, pass_hash, role, full_name) VALUES ('admin', $1, 'admin', 'Chief Arbiter')",
    [bcrypt.hashSync('TestAdmin@2026', 10)]
  );
  const { app, activateCountdownIfDue } = createApp();
  const server = app.listen(0);
  const port = server.address().port;

  try {
    // Login & security headers check
    const loginRes = await req(port, 'POST', '/api/auth/login', {
      username: 'admin',
      password: 'TestAdmin@2026',
    });
    assert.strictEqual(loginRes.status, 200);
    assert.strictEqual(loginRes.headers['x-content-type-options'], 'nosniff');
    assert.strictEqual(loginRes.headers['x-frame-options'], 'DENY');
    const adminToken = loginRes.body.token;
    const authHeader = { Authorization: `Bearer ${adminToken}` };

    // Invalid ID parameter check
    const badMatchId = await req(port, 'GET', '/api/match/not-a-number');
    assert.strictEqual(badMatchId.status, 400);

    // Public student registration requires Fair-Play policy acceptance & safe photo URL
    const badReg = await req(port, 'POST', '/api/students', {
      name: 'Arjun',
      reg_no: 'MCA26A01',
      section: 'A',
      accepted: false,
    });
    assert.strictEqual(badReg.status, 400);

    const xssPhotoReg = await req(port, 'POST', '/api/students', {
      name: 'Arjun',
      reg_no: 'MCA26A01',
      section: 'A',
      photo_url: 'javascript:alert(1)',
      accepted: true,
    });
    assert.strictEqual(xssPhotoReg.status, 400);

    const goodReg = await req(port, 'POST', '/api/students', {
      name: 'Arjun Kumar',
      reg_no: 'MCA26A01',
      section: 'A',
      accepted: true,
    });
    assert.strictEqual(goodReg.status, 201);

    const dupReg = await req(port, 'POST', '/api/students', {
      name: 'Duplicate',
      reg_no: 'MCA26A01',
      section: 'B',
      accepted: true,
    });
    assert.strictEqual(dupReg.status, 409);

    // Import 3 more via CSV
    const csvRes = await req(
      port,
      'POST',
      '/api/admin/import',
      {
        csv: 'name,reg_no,section\nDiya Sharma,MCA26A02,A\nKarthik Rao,MCA26B01,B\nMeera Nair,MCA26B02,B',
      },
      authHeader
    );
    assert.strictEqual(csvRes.status, 200);
    assert.strictEqual(csvRes.body.imported, 3);

    await req(port, 'POST', '/api/admin/verify', { all: true }, authHeader);
    await req(port, 'POST', '/api/admin/registration', { status: 'closed' }, authHeader);

    const refRes = await req(
      port,
      'POST',
      '/api/admin/users',
      { username: 'ref1', password: 'RefPassword1', role: 'referee', full_name: 'Arbiter One' },
      authHeader
    );
    assert.strictEqual(refRes.status, 201);
    const refereeId = refRes.body.user.refereeId;

    // Generate draw + pre-start redraw
    const draw1 = await req(port, 'POST', '/api/admin/draw', {}, authHeader);
    assert.strictEqual(draw1.status, 200);
    const draw2 = await req(port, 'POST', '/api/admin/draw', {}, authHeader);
    assert.strictEqual(draw2.status, 200);
    assert.strictEqual(draw2.body.isRedraw, true);

    // Test 10->1 countdown launch (1s for fast test) with autoAssignReferee: true
    const cdStart = await req(
      port,
      'POST',
      '/api/admin/countdown/start',
      { scope: 'round', seconds: 1, autoAssignReferee: true },
      authHeader
    );
    assert.strictEqual(cdStart.status, 200);
    assert.strictEqual(cdStart.body.matchCount, 2);

    await new Promise((r) => setTimeout(r, 1150));
    const activated = await activateCountdownIfDue();
    assert.strictEqual(activated.length, 2, 'Countdown completion must transition all round matches to live');

    const r1Matches = (await req(port, 'GET', '/api/admin/matches', null, authHeader)).body;
    assert.strictEqual(r1Matches.length, 2);
    for (const m of r1Matches) {
      assert.strictEqual(m.status, 'live');
      assert.notStrictEqual(m.ws, m.bs, 'Round 1 2A+2B must pair cross-section');
    }

    // Play Fool's Mate on match 1
    const m1 = r1Matches[0];
    const illegal = await req(
      port,
      'POST',
      `/api/matches/${m1.id}/move`,
      { from: 'e2', to: 'e5' },
      { 'x-code': m1.white_code }
    );
    assert.strictEqual(illegal.status, 400);

    await req(port, 'POST', `/api/matches/${m1.id}/move`, { from: 'f2', to: 'f3' }, { 'x-code': m1.white_code });
    await req(port, 'POST', `/api/matches/${m1.id}/move`, { from: 'e7', to: 'e5' }, { 'x-code': m1.black_code });
    await req(port, 'POST', `/api/matches/${m1.id}/move`, { from: 'g2', to: 'g4' }, { 'x-code': m1.white_code });
    const mate = await req(
      port,
      'POST',
      `/api/matches/${m1.id}/move`,
      { from: 'd8', to: 'h4' },
      { 'x-code': m1.black_code }
    );
    assert.strictEqual(mate.status, 200);
    assert.strictEqual(mate.body.proposedResult, '0-1');

    const c1 = await req(port, 'POST', `/api/matches/${m1.id}/confirm`, { result: '0-1' }, authHeader);
    assert.strictEqual(c1.status, 200);

    // Match 2: draw -> rapid tiebreak -> confirmation -> auto-generate Final
    const m2 = r1Matches[1];
    const drawConfirm = await req(
      port,
      'POST',
      `/api/matches/${m2.id}/confirm`,
      { result: '1/2-1/2', reason: 'Agreed draw in 10m game' },
      authHeader
    );
    assert.strictEqual(drawConfirm.body.tiebreakStarted, true);
    assert.strictEqual(drawConfirm.body.stage, 1);

    const c2 = await req(
      port,
      'POST',
      `/api/matches/${m2.id}/confirm`,
      { result: '1-0', reason: 'Rapid tiebreak win' },
      authHeader
    );
    assert.strictEqual(c2.body.confirmed, true);

    const bracketAfterR1 = (await req(port, 'GET', '/api/bracket')).body;
    assert.strictEqual(bracketAfterR1.rounds.length, 2);
    assert.strictEqual(bracketAfterR1.rounds[1].label, 'Final');

    const finalMatch = (await req(port, 'GET', '/api/admin/matches', null, authHeader)).body.find(
      (x) => x.round === 2
    );
    await req(port, 'POST', `/api/admin/matches/${finalMatch.id}/schedule`, { referee_id: refereeId }, authHeader);
    await req(port, 'POST', `/api/matches/${finalMatch.id}/start`, {}, authHeader);
    await req(
      port,
      'POST',
      `/api/matches/${finalMatch.id}/confirm`,
      { result: '1-0', reason: 'Final decisive win' },
      authHeader
    );

    const finalStats = (await req(port, 'GET', '/api/stats')).body;
    assert.strictEqual(finalStats.status, 'complete');
    assert.strictEqual(finalStats.champion_id, finalMatch.white_id);

    // Team Championship: enforce referee assignment before starting
    await req(port, 'POST', '/api/admin/team/config', { team_size: 2 }, authHeader);
    const allStudents = (await req(port, 'GET', '/api/students')).body;
    const aIds = allStudents.filter((s) => s.section === 'A').map((s) => s.id);
    const bIds = allStudents.filter((s) => s.section === 'B').map((s) => s.id);
    const lineupRes = await req(port, 'POST', '/api/admin/team/lineup', { a_ids: aIds, b_ids: bIds }, authHeader);
    assert.strictEqual(lineupRes.status, 200);

    const teamBoards = (await req(port, 'GET', '/api/team/admin', null, authHeader)).body.boards;
    const noRefStart = await req(port, 'POST', `/api/team/matches/${teamBoards[0].id}/start`, {}, authHeader);
    assert.strictEqual(noRefStart.status, 400, 'Team board start must require an assigned referee');

    for (const tb of teamBoards) {
      await req(port, 'POST', `/api/admin/team/matches/${tb.id}/referee`, { referee_id: refereeId }, authHeader);
      await req(port, 'POST', `/api/team/matches/${tb.id}/start`, {}, authHeader);
    }

    await req(
      port,
      'POST',
      `/api/team/matches/${teamBoards[0].id}/confirm`,
      { result: '1-0', reason: 'Board 1 win' },
      authHeader
    );
    await req(
      port,
      'POST',
      `/api/team/matches/${teamBoards[1].id}/confirm`,
      { result: '1-0', reason: 'Board 2 win (Section B white)' },
      authHeader
    );

    const tiedTeam = (await req(port, 'GET', '/api/team')).body;
    assert.strictEqual(tiedTeam.team.status, 'tiebreak');
    const tbBoard = tiedTeam.boards.find((b) => b.is_tiebreak);
    assert.ok(tbBoard);

    await req(port, 'POST', `/api/team/matches/${tbBoard.id}/start`, {}, authHeader);
    await req(
      port,
      'POST',
      `/api/team/matches/${tbBoard.id}/confirm`,
      { result: '1-0', reason: 'Tiebreak win' },
      authHeader
    );

    const finishedTeam = (await req(port, 'GET', '/api/team')).body;
    assert.strictEqual(finishedTeam.team.status, 'complete');
    assert.ok(['A', 'B'].includes(finishedTeam.team.winner_section));

    // Change password check
    const pwdChange = await req(
      port,
      'POST',
      '/api/auth/change-password',
      { current_password: 'TestAdmin@2026', new_password: 'NewAdminPass@2026' },
      authHeader
    );
    assert.strictEqual(pwdChange.status, 200);

    // Immutable audit log + DB trigger check
    const auditRes = (await req(port, 'GET', '/api/admin/audit', null, authHeader)).body;
    assert.strictEqual(auditRes.chainValid, true);

    let mutateBlocked = false;
    try {
      await query("UPDATE audit_logs SET action = 'tampered' WHERE id = 1");
    } catch {
      mutateBlocked = true;
    }
    assert.strictEqual(mutateBlocked, true);

    const csvOut = await req(port, 'GET', '/api/admin/export.csv', null, authHeader);
    assert.strictEqual(csvOut.status, 200);
    const pdfOut = await req(port, 'GET', '/api/admin/export.pdf', null, authHeader);
    assert.strictEqual(pdfOut.status, 200);
    assert.ok(pdfOut.body.slice(0, 4).toString('utf8') === '%PDF');

    console.log('   All end-to-end API, countdown, security, chess, team & audit tests PASSED!');
  } finally {
    server.close();
    await closeDb();
  }
}

runTests().catch((e) => {
  console.error('TEST FAILED:', e);
  process.exit(1);
});
