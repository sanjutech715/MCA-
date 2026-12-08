const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const ExcelJS = require('exceljs');
const { Chess } = require('chess.js');

const { initDb, query, q1, tx } = require('./db');
const { generatePairings, getRoundLabel } = require('./pairing');
const { buildTournamentPdfBuffer } = require('./pdf');
const {
  canonicalJson,
  parsePositiveId,
  sanitizePhotoUrl,
  parseCsvLine,
  csvFormulaSafe,
  replayMatch,
  clockKeyForSan,
  createRateLimiter,
  securityHeaders,
} = require('./helpers');

function getJwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16) {
    return process.env.JWT_SECRET;
  }
  const secretDir = path.join(__dirname, '..', 'data');
  const secretFile = path.join(secretDir, '.jwt_secret');
  try {
    if (fs.existsSync(secretFile)) {
      return fs.readFileSync(secretFile, 'utf8').trim();
    }
    fs.mkdirSync(secretDir, { recursive: true });
    const generated = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(48).toString('hex');
  }
}

const SECRET = getJwtSecret();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const err = (message, status = 400) => Object.assign(new Error(message), { status });

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((e) => {
    if (!e.status) console.error('[API Error]', e);
    const isUnique = e.code === '23505';
    const status = e.status || (isUnique ? 409 : 500);
    const message = isUnique
      ? 'Duplicate entry: register number or assignment already exists'
      : e.status
      ? e.message
      : 'Internal server error';
    res.status(status).json({ error: message });
  });

// 8-character cryptographically random player code per match
const hexCode = () => crypto.randomBytes(4).toString('hex').toUpperCase();

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(express.json({ limit: '4mb' }));

  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir));

  // Rate limiters (relaxed in automated test runs if DISABLE_RATE_LIMIT=1)
  const loginLimiter =
    process.env.DISABLE_RATE_LIMIT === '1'
      ? (_req, _res, next) => next()
      : createRateLimiter({
          windowMs: 15 * 60 * 1000,
          max: 25,
          message: 'Too many login attempts; please wait before trying again',
        });

  const moveLimiter =
    process.env.DISABLE_RATE_LIMIT === '1'
      ? (_req, _res, next) => next()
      : createRateLimiter({
          windowMs: 60 * 1000,
          max: 120,
          message: 'Move rate limit exceeded',
        });

  // ---- SSE Spectator & Live Countdown Stream
  const sseClients = new Set();
  const MAX_SSE_CLIENTS = 1000;

  app.get('/api/live', (req, res) => {
    if (sseClients.size >= MAX_SSE_CLIENTS) {
      return res.status(503).json({ error: 'Spectator stream capacity reached' });
    }
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.flushHeaders?.();
    res.write('data: {"type":"connected"}\n\n');
    sseClients.add(res);
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25000);
    heartbeat.unref();
    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  function emitLiveUpdate(type = 'mutation', extra = {}) {
    const payload = `data: ${JSON.stringify({ type, ts: Date.now(), ...extra })}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET') {
      res.on('finish', () => {
        if (res.statusCode < 400) emitLiveUpdate('mutation');
      });
    }
    next();
  });

  // ---- Auth & Immutable Hash-Chained Audit Log
  const auth = (...roles) => (req, res, next) => {
    try {
      const header = req.get('authorization') || '';
      const token = header.startsWith('Bearer ') ? header.slice(7) : '';
      if (!token) throw new Error('missing token');
      const payload = jwt.verify(token, SECRET);
      if (roles.length && !roles.includes(payload.role)) {
        return res.status(403).json({ error: 'forbidden: insufficient role permissions' });
      }
      req.user = payload;
      next();
    } catch {
      res.status(401).json({ error: 'unauthorized' });
    }
  };

  async function audit(c, actor, actorRole, action, details = {}) {
    const prevRow = await q1(c, 'SELECT hash FROM audit_logs ORDER BY id DESC LIMIT 1');
    const prevHash = prevRow ? prevRow.hash : 'GENESIS';
    const cleanDetails = JSON.parse(JSON.stringify(details || {}));
    const hash = crypto
      .createHash('sha256')
      .update(prevHash + canonicalJson({ actor, actorRole, action, details: cleanDetails }))
      .digest('hex');
    await c.query(
      'INSERT INTO audit_logs(actor, actor_role, action, details, prev_hash, hash) VALUES ($1, $2, $3, $4, $5, $6)',
      [actor, actorRole, action, JSON.stringify(cleanDetails), prevHash, hash]
    );
  }

  // ---- Match & Round Helpers
  async function lockMatch(c, id) {
    const m = await q1(c, 'SELECT * FROM matches WHERE id = $1 FOR UPDATE', [id]);
    if (!m) throw err('Match not found', 404);
    return m;
  }

  async function proposeMatchResult(c, match, result, reason) {
    await c.query(
      "UPDATE matches SET status = 'awaiting', proposed_result = $2, reason = $3 WHERE id = $1",
      [match.id, result, reason]
    );
  }

  async function getActiveParticipants(c) {
    const res = await c.query(`
      SELECT p.student_id AS id, p.bye_used, sc.code AS section, s.name, s.reg_no
      FROM participants p
      JOIN students s ON s.id = p.student_id
      JOIN sections sc ON sc.id = s.section_id
      WHERE p.status = 'active'
      ORDER BY s.id
    `);
    return res.rows;
  }

  async function createRoundMatches(c, roundNumber, activePlayers, prioritizeCrossSection, timeMs) {
    const label = getRoundLabel(activePlayers.length, roundNumber);
    const { seed, pairs, bye } = generatePairings(activePlayers, prioritizeCrossSection);
    const roundRow = await q1(
      c,
      'INSERT INTO rounds(tournament_id, number, label, seed) VALUES (1, $1, $2, $3) RETURNING id',
      [roundNumber, label, seed]
    );
    const initialFen = new Chess().fen();

    const insertMatch = async (boardNo, whiteId, blackId, isBye) => {
      const code = `R${roundNumber}-M${String(boardNo).padStart(2, '0')}`;
      await c.query(
        `INSERT INTO matches (
          round_id, match_code, board_no, white_id, black_id, is_bye,
          status, winner_id, white_code, black_code, fen, white_ms, black_ms
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12)`,
        [
          roundRow.id,
          code,
          boardNo,
          whiteId,
          blackId,
          isBye,
          isBye ? 'confirmed' : 'scheduled',
          isBye ? whiteId : null,
          hexCode(),
          hexCode(),
          initialFen,
          timeMs,
        ]
      );
    };

    let boardNo = 1;
    for (const pair of pairs) {
      await insertMatch(boardNo++, pair.white.id, pair.black.id, false);
    }
    if (bye) {
      await insertMatch(boardNo, bye.id, null, true);
      await c.query('UPDATE participants SET bye_used = TRUE WHERE student_id = $1', [bye.id]);
    }

    await audit(c, 'system', 'system', 'round_created', {
      round: roundNumber,
      label,
      seed,
      totalPlayers: activePlayers.length,
      crossSectionPrioritized: prioritizeCrossSection,
      pairs: pairs.map((p) => ({ white: p.white.id, black: p.black.id })),
      byePlayerId: bye ? bye.id : null,
    });

    return { roundId: roundRow.id, label, seed };
  }

  async function advanceRoundIfReady(c, runnerUpId = null) {
    const maxRoundRow = await q1(c, 'SELECT MAX(number) AS n FROM rounds');
    const currentRoundNo = maxRoundRow?.n || 0;
    if (!currentRoundNo) return;

    const unconfirmed = await q1(
      c,
      `SELECT 1 AS x FROM matches m
       JOIN rounds r ON r.id = m.round_id
       WHERE r.number = $1 AND m.status <> 'confirmed'`,
      [currentRoundNo]
    );
    if (unconfirmed) return;

    const active = await getActiveParticipants(c);
    if (active.length === 1) {
      await c.query(
        "UPDATE tournaments SET champion_id = $1, runner_up_id = COALESCE($2, runner_up_id), status = 'complete' WHERE id = 1",
        [active[0].id, runnerUpId]
      );
      await audit(c, 'system', 'system', 'champion_crowned', {
        championId: active[0].id,
        runnerUpId,
      });
      return;
    }

    if (active.length > 1) {
      const t = await q1(c, 'SELECT time_ms FROM tournaments WHERE id = 1');
      await createRoundMatches(c, currentRoundNo + 1, active, false, t.time_ms);
    }
  }

  // ---- Synchronized 10-to-1 Reverse Countdown Activation
  async function activateCountdownIfDue() {
    const due = await q1(
      { query },
      'SELECT countdown_target_at, countdown_scope, countdown_started_by FROM tournaments WHERE id = 1 AND countdown_target_at IS NOT NULL'
    );
    if (!due || new Date(due.countdown_target_at).getTime() > Date.now()) {
      return [];
    }

    const startedIds = await tx(async (c) => {
      const t = await q1(c, 'SELECT * FROM tournaments WHERE id = 1 FOR UPDATE');
      if (!t.countdown_target_at || new Date(t.countdown_target_at).getTime() > Date.now()) {
        return [];
      }

      const scope = t.countdown_scope || 'round';
      let targetMatches = [];
      if (scope.startsWith('match:')) {
        const mId = Number(scope.split(':')[1]);
        targetMatches = (
          await c.query("SELECT * FROM matches WHERE id = $1 AND status = 'scheduled' AND NOT is_bye FOR UPDATE", [mId])
        ).rows;
      } else {
        targetMatches = (
          await c.query(
            `SELECT m.* FROM matches m
             JOIN rounds r ON r.id = m.round_id
             WHERE r.number = (SELECT MAX(number) FROM rounds)
               AND m.status = 'scheduled' AND NOT m.is_bye
             ORDER BY m.board_no FOR UPDATE`
          )
        ).rows;
      }

      const activated = [];
      for (const m of targetMatches) {
        if (!m.referee_id) continue;
        const conflict = await q1(
          c,
          `SELECT 1 AS x FROM matches
           WHERE status IN ('live', 'awaiting') AND id <> $1
             AND (white_id IN ($2, $3) OR black_id IN ($2, $3))`,
          [m.id, m.white_id, m.black_id]
        );
        if (conflict) continue;
        await c.query("UPDATE matches SET status = 'live', last_ts = NOW() WHERE id = $1", [m.id]);
        activated.push(m.id);
      }

      await c.query(
        `UPDATE tournaments
         SET countdown_target_at = NULL,
             countdown_scope = NULL,
             countdown_started_by = NULL,
             draw_locked = CASE WHEN $1 > 0 THEN TRUE ELSE draw_locked END,
             status = CASE WHEN $1 > 0 THEN 'running' ELSE status END
         WHERE id = 1`,
        [activated.length]
      );

      if (activated.length > 0) {
        await audit(c, t.countdown_started_by || 'admin', 'admin', 'countdown_started_matches', {
          scope,
          matchIds: activated,
        });
      }
      return activated;
    });

    if (startedIds.length > 0) {
      emitLiveUpdate('countdown_live', { matchIds: startedIds });
    } else {
      emitLiveUpdate('mutation');
    }
    return startedIds;
  }

  // ---- Auth Routes
  app.post(
    '/api/auth/login',
    loginLimiter,
    wrap(async (req, res) => {
      const { username, password } = req.body || {};
      if (!username || !password) throw err('Username and password are required');
      const user = await q1(
        { query },
        `SELECT u.*, r.id AS referee_id
         FROM admin_users u
         LEFT JOIN referees r ON r.user_id = u.id
         WHERE u.username = $1`,
        [String(username).trim()]
      );
      if (!user || !bcrypt.compareSync(String(password), user.pass_hash)) {
        throw err('Invalid username or password', 401);
      }
      const token = jwt.sign(
        {
          id: user.id,
          username: user.username,
          role: user.role,
          fullName: user.full_name,
          refereeId: user.referee_id || null,
        },
        SECRET,
        { expiresIn: '12h' }
      );
      res.json({
        token,
        user: {
          id: user.id,
          username: user.username,
          role: user.role,
          fullName: user.full_name,
          refereeId: user.referee_id || null,
        },
      });
    })
  );

  app.post(
    '/api/auth/change-password',
    auth('admin', 'referee'),
    wrap(async (req, res) => {
      const { current_password, new_password } = req.body || {};
      if (!current_password || !new_password || String(new_password).length < 8) {
        throw err('Current password and new password (min 8 characters) are required');
      }
      await tx(async (c) => {
        const user = await q1(c, 'SELECT * FROM admin_users WHERE id = $1', [req.user.id]);
        if (!user || !bcrypt.compareSync(String(current_password), user.pass_hash)) {
          throw err('Current password is incorrect', 401);
        }
        await c.query('UPDATE admin_users SET pass_hash = $2 WHERE id = $1', [
          user.id,
          bcrypt.hashSync(String(new_password), 10),
        ]);
        await audit(c, req.user.username, req.user.role, 'password_changed', {});
      });
      res.json({ ok: true });
    })
  );

  app.get(
    '/api/auth/me',
    auth('admin', 'referee'),
    wrap(async (req, res) => {
      res.json({ user: req.user });
    })
  );

  // ---- Public Tournament & Stats Routes
  app.get(
    '/api/stats',
    wrap(async (req, res) => {
      await activateCountdownIfDue();
      const stats = await q1(
        { query },
        `SELECT
          (SELECT COUNT(*)::int FROM students) AS total,
          (SELECT COUNT(*)::int FROM students st JOIN sections sc ON sc.id = st.section_id WHERE sc.code = 'A') AS a_count,
          (SELECT COUNT(*)::int FROM students st JOIN sections sc ON sc.id = st.section_id WHERE sc.code = 'B') AS b_count,
          (SELECT COUNT(*)::int FROM students WHERE verified = TRUE) AS eligible,
          (SELECT COUNT(*)::int FROM participants WHERE status = 'eliminated') AS eliminated,
          (SELECT CASE
            WHEN EXISTS (SELECT 1 FROM participants)
              THEN (SELECT COUNT(*)::int FROM participants WHERE status = 'active')
            ELSE (SELECT COUNT(*)::int FROM students WHERE verified = TRUE)
          END) AS qualified,
          (SELECT COUNT(*)::int FROM matches WHERE status = 'live') AS live_matches,
          (SELECT COALESCE(MAX(number), 0)::int FROM rounds) AS current_round,
          t.name, t.reg_status, t.draw_locked, t.status, t.champion_id, t.runner_up_id,
          t.participant_cap, t.time_ms, t.countdown_target_at, t.countdown_scope, t.countdown_started_by,
          tc.status AS team_status, tc.winner_section AS team_winner_section,
          tc.a_score AS team_a_score, tc.b_score AS team_b_score, tc.tiebreak_note AS team_tiebreak_note
         FROM tournaments t
         JOIN team_championship tc ON tc.id = 1
         WHERE t.id = 1`
      );
      res.json({ ...stats, spectators_online: sseClients.size, server_now: Date.now() });
    })
  );

  app.get(
    '/api/player-status/:regNo',
    wrap(async (req, res) => {
      const reg = String(req.params.regNo || '').trim().toUpperCase();
      if (!reg) throw err('Register number is required');
      const stu = await q1(
        { query },
        `SELECT s.id, s.name, s.reg_no, sc.code AS section, s.verified,
                p.status AS participant_status, p.eliminated_round, p.bye_used,
                t.champion_id
         FROM students s
         JOIN sections sc ON sc.id = s.section_id
         JOIN tournaments t ON t.id = 1
         LEFT JOIN participants p ON p.student_id = s.id
         WHERE s.reg_no = $1`,
        [reg]
      );
      if (!stu) throw err('Register number not found', 404);

      const currentMatch = await q1(
        { query },
        `SELECT m.id, m.match_code AS code, m.status, m.is_bye, m.white_id, m.black_id,
                r.label AS round_label,
                w.name AS wn, wx.code AS ws,
                b.name AS bn, bx.code AS bs
         FROM matches m
         JOIN rounds r ON r.id = m.round_id
         JOIN students w ON w.id = m.white_id
         JOIN sections wx ON wx.id = w.section_id
         LEFT JOIN students b ON b.id = m.black_id
         LEFT JOIN sections bx ON bx.id = b.section_id
         WHERE (m.white_id = $1 OR m.black_id = $1)
           AND m.status IN ('scheduled', 'live', 'awaiting')
         ORDER BY r.number DESC LIMIT 1`,
        [stu.id]
      );

      const isEliminated = stu.participant_status === 'eliminated';
      res.json({
        student: stu,
        isEliminated,
        rematchAllowed: !isEliminated,
        mode: isEliminated
          ? 'spectator_only'
          : currentMatch
          ? 'assigned_match'
          : stu.champion_id === stu.id
          ? 'champion'
          : 'waiting_lobby',
        currentMatch: currentMatch || null,
      });
    })
  );

  app.post(
    '/api/player/login',
    loginLimiter,
    wrap(async (req, res) => {
      const name = String(req.body?.name || '').trim();
      const reg = String(req.body?.reg_no || '').trim().toUpperCase();
      if (!name || !reg) throw err('Name and register number are required');

      const stu = await q1(
        { query },
        `SELECT s.id, s.name, s.reg_no, sc.code AS section, s.verified,
                p.status AS participant_status, p.eliminated_round, p.bye_used,
                t.champion_id
         FROM students s
         JOIN sections sc ON sc.id = s.section_id
         JOIN tournaments t ON t.id = 1
         LEFT JOIN participants p ON p.student_id = s.id
         WHERE s.reg_no = $1 AND LOWER(TRIM(s.name)) = LOWER(TRIM($2))`,
        [reg, name]
      );
      if (!stu) throw err('Name and register number do not match', 401);

      const currentMatch = await q1(
        { query },
        `SELECT m.id, m.match_code AS code, m.status, m.is_bye, m.white_id, m.black_id,
                r.label AS round_label,
                w.name AS wn, wx.code AS ws,
                b.name AS bn, bx.code AS bs
         FROM matches m
         JOIN rounds r ON r.id = m.round_id
         JOIN students w ON w.id = m.white_id
         JOIN sections wx ON wx.id = w.section_id
         LEFT JOIN students b ON b.id = m.black_id
         LEFT JOIN sections bx ON bx.id = b.section_id
         WHERE (m.white_id = $1 OR m.black_id = $1)
           AND m.status IN ('scheduled', 'live', 'awaiting')
         ORDER BY r.number DESC LIMIT 1`,
        [stu.id]
      );

      const isEliminated = stu.participant_status === 'eliminated';
      res.json({
        student: stu,
        isEliminated,
        rematchAllowed: !isEliminated,
        mode: isEliminated
          ? 'spectator_only'
          : currentMatch
          ? 'assigned_match'
          : stu.champion_id === stu.id
          ? 'champion'
          : 'waiting_lobby',
        currentMatch: currentMatch || null,
      });
    })
  );

  app.get(
    '/api/students',
    wrap(async (req, res) => {
      const rows = (
        await query(`
          SELECT
            s.id, s.name, s.reg_no, sc.code AS section, s.department,
            s.photo_url, s.verified, s.fair_play_accepted, s.created_at,
            p.status AS participant_status, p.bye_used, p.eliminated_round
          FROM students s
          JOIN sections sc ON sc.id = s.section_id
          LEFT JOIN participants p ON p.student_id = s.id
          ORDER BY sc.code, s.name
        `)
      ).rows;
      res.json(rows);
    })
  );

  app.post(
    '/api/students',
    wrap(async (req, res) => {
      const { name, reg_no, section, department, photo_url, accepted } = req.body || {};
      if (!accepted) {
        throw err('You must read and accept the Fair-Play Policy before registering');
      }
      const cleanName = String(name || '').trim();
      const cleanReg = String(reg_no || '').trim().toUpperCase();
      if (!cleanName || cleanName.length > 120) throw err('Valid student name (1-120 chars) is required');
      if (!cleanReg || !/^[A-Z0-9_-]{2,40}$/.test(cleanReg)) {
        throw err('Register number must be 2-40 alphanumeric characters (A-Z, 0-9, -, _)');
      }
      const sec = String(section || '').trim().toUpperCase();
      if (!['A', 'B'].includes(sec)) throw err('Section must be A or B');
      const safePhoto = sanitizePhotoUrl(photo_url);

      const result = await tx(async (c) => {
        const t = await q1(c, 'SELECT reg_status, participant_cap FROM tournaments WHERE id = 1 FOR UPDATE');
        if (t.reg_status !== 'open') throw err('Registration is currently closed');

        const countRow = await q1(c, 'SELECT COUNT(*)::int AS n FROM students');
        if (countRow.n >= t.participant_cap) {
          throw err(`Participant cap (${t.participant_cap}) has been reached`);
        }

        const existing = await q1(
          c,
          'SELECT id FROM students WHERE reg_no = $1 OR LOWER(TRIM(name)) = LOWER(TRIM($2))',
          [cleanReg, cleanName]
        );
        if (existing) {
          throw err('This player is already registered. Use Name + Register Number to login.', 409);
        }

        const inserted = await q1(
          c,
          `INSERT INTO students(name, reg_no, section_id, department, photo_url, fair_play_accepted)
           SELECT $1, $2, id, $4, $5, TRUE FROM sections WHERE code = $3
           RETURNING id, name, reg_no`,
          [cleanName, cleanReg, sec, String(department || 'MCA').trim().slice(0, 60) || 'MCA', safePhoto]
        );
        await audit(c, inserted.reg_no, 'student', 'student_registered', {
          id: inserted.id,
          section: sec,
        });
        return inserted;
      });

      res.status(201).json({ ok: true, student: result });
    })
  );

  const matchSelectSql = `
    SELECT
      m.id, m.match_code AS code, r.number AS round, r.label AS round_label, r.seed AS round_seed,
      m.board_no, m.is_bye, m.status, m.stage, m.winner_id, m.proposed_result, m.reason,
      m.referee_id, rf.full_name AS referee_name, m.scheduled_at,
      m.white_id, m.black_id,
      w.name AS wn, w.reg_no AS wr, wx.code AS ws, w.photo_url AS wphoto,
      b.name AS bn, b.reg_no AS br, bx.code AS bs, b.photo_url AS bphoto
    FROM matches m
    JOIN rounds r ON r.id = m.round_id
    JOIN students w ON w.id = m.white_id
    JOIN sections wx ON wx.id = w.section_id
    LEFT JOIN students b ON b.id = m.black_id
    LEFT JOIN sections bx ON bx.id = b.section_id
    LEFT JOIN referees rf ON rf.id = m.referee_id
  `;

  app.get(
    '/api/bracket',
    wrap(async (req, res) => {
      await activateCountdownIfDue();
      const tournament = await q1(
        { query },
        `SELECT t.*,
          ch.name AS champion_name, ch.reg_no AS champion_reg, chs.code AS champion_section, ch.photo_url AS champion_photo,
          ru.name AS runner_up_name, ru.reg_no AS runner_up_reg, rus.code AS runner_up_section
         FROM tournaments t
         LEFT JOIN students ch ON ch.id = t.champion_id
         LEFT JOIN sections chs ON chs.id = ch.section_id
         LEFT JOIN students ru ON ru.id = t.runner_up_id
         LEFT JOIN sections rus ON rus.id = ru.section_id
         WHERE t.id = 1`
      );
      const rounds = (
        await query('SELECT id, number, label, seed, created_at FROM rounds ORDER BY number')
      ).rows;
      const matches = (
        await query(matchSelectSql + ' ORDER BY r.number, m.board_no')
      ).rows;
      res.json({ tournament, rounds, matches });
    })
  );

  app.get(
    '/api/match/:id',
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'match ID');
      const m = await q1(
        { query },
        matchSelectSql.replace(
          'm.id,',
          'm.id, m.san, m.fen, m.white_ms, m.black_ms, m.last_ts,'
        ) + ' WHERE m.id = $1',
        [id]
      );
      if (!m) throw err('Match not found', 404);
      const g = replayMatch(m.san);
      const history = (
        await query(
          'SELECT id, stage, result, reported_by, reason, pgn, created_at FROM match_results WHERE match_id = $1 ORDER BY id',
          [m.id]
        )
      ).rows;
      const reports = (
        await query(
          'SELECT id, category, status, created_at FROM fair_play_reports WHERE match_id = $1 ORDER BY id DESC',
          [m.id]
        )
      ).rows;
      res.json({
        ...m,
        now: Date.now(),
        pgn: g.pgn(),
        turn: g.turn(),
        inCheck: g.inCheck(),
        canClaimDraw: g.isDraw(),
        history,
        reports,
      });
    })
  );

  app.get(
    '/api/leaderboard',
    wrap(async (req, res) => {
      const tournament = await q1({ query }, 'SELECT * FROM tournaments WHERE id = 1');
      const matches = (
        await query(matchSelectSql + ' ORDER BY r.number, m.board_no')
      ).rows;
      const students = (
        await query(`
          SELECT s.id, s.name, s.reg_no, sc.code AS section, s.photo_url, p.status AS participant_status, p.eliminated_round
          FROM students s
          JOIN sections sc ON sc.id = s.section_id
          LEFT JOIN participants p ON p.student_id = s.id
        `)
      ).rows;

      const byId = new Map();
      for (const s of students) {
        byId.set(s.id, { ...s, wins: 0, byes: 0, maxRound: 0, matches: [] });
      }

      for (const m of matches) {
        const w = byId.get(m.white_id);
        const b = m.black_id ? byId.get(m.black_id) : null;
        if (w) w.maxRound = Math.max(w.maxRound, m.round);
        if (b) b.maxRound = Math.max(b.maxRound, m.round);

        if (m.status === 'confirmed') {
          if (m.is_bye && w) {
            w.byes += 1;
            w.matches.push({ code: m.code, round: m.round_label, opponent: 'BYE', result: 'BYE' });
          } else if (w && b) {
            const wWon = m.winner_id === m.white_id;
            if (wWon) w.wins += 1;
            else b.wins += 1;
            w.matches.push({
              code: m.code,
              round: m.round_label,
              opponent: `${m.bn} (${m.bs})`,
              result: wWon ? 'WIN' : 'LOSS',
              matchId: m.id,
            });
            b.matches.push({
              code: m.code,
              round: m.round_label,
              opponent: `${m.wn} (${m.ws})`,
              result: wWon ? 'LOSS' : 'WIN',
              matchId: m.id,
            });
          }
        }
      }

      const maxRound = Math.max(0, ...matches.map((m) => m.round));
      const finalMatch = matches.find((m) => m.round === maxRound && !m.is_bye && m.status === 'confirmed');
      const championId = tournament.champion_id || finalMatch?.winner_id || null;
      const runnerUpId =
        tournament.runner_up_id ||
        (finalMatch && finalMatch.winner_id
          ? finalMatch.winner_id === finalMatch.white_id
            ? finalMatch.black_id
            : finalMatch.white_id
          : null);

      const semiFinalists =
        maxRound >= 2
          ? matches
              .filter((m) => m.round === maxRound - 1 && !m.is_bye && m.status === 'confirmed' && m.winner_id)
              .map((m) => (m.winner_id === m.white_id ? m.black_id : m.white_id))
              .filter((id) => id && id !== championId && id !== runnerUpId)
          : [];

      const standings = [...byId.values()]
        .filter((p) => p.participant_status || p.wins > 0 || p.maxRound > 0)
        .sort((a, b) => {
          if (a.id === championId) return -1;
          if (b.id === championId) return 1;
          if (a.id === runnerUpId) return -1;
          if (b.id === runnerUpId) return 1;
          if (b.wins !== a.wins) return b.wins - a.wins;
          if (b.maxRound !== a.maxRound) return b.maxRound - a.maxRound;
          return a.name.localeCompare(b.name);
        });

      res.json({
        tournament,
        champion: championId ? byId.get(championId) || null : null,
        runnerUp: runnerUpId ? byId.get(runnerUpId) || null : null,
        thirdPlace: semiFinalists[0] ? byId.get(semiFinalists[0]) || null : null,
        semiFinalists: semiFinalists.map((id) => byId.get(id)).filter(Boolean),
        standings,
      });
    })
  );

  // ---- Interactive Player Moves, Draw Claim & Resignation (Individual Knockout)
  app.post(
    '/api/matches/:id/move',
    moveLimiter,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'match ID');
      const code = String(req.get('x-code') || '').trim().toUpperCase();
      const result = await tx(async (c) => {
        const m = await lockMatch(c, id);
        if (m.status !== 'live') throw err('Match is not currently live');

        const g = replayMatch(m.san);
        const turn = g.turn();
        const expectedCode = turn === 'w' ? m.white_code : m.black_code;
        if (!code || code !== expectedCode) {
          throw err('Invalid player match code or not your turn', 403);
        }
        const playerId = turn === 'w' ? m.white_id : m.black_id;
        const pRow = await q1(
          c,
          'SELECT status FROM participants WHERE tournament_id = 1 AND student_id = $1',
          [playerId]
        );
        if (pRow?.status === 'eliminated') {
          throw err('Eliminated players cannot play or rematch — Live Spectator Mode only', 403);
        }

        const ck = clockKeyForSan(m.san);
        const elapsed = m.last_ts ? Date.now() - new Date(m.last_ts).getTime() : 0;
        const remaining = m[ck] - elapsed;
        if (remaining <= 0) {
          await c.query(`UPDATE matches SET ${ck} = 0 WHERE id = $1`, [m.id]);
          await proposeMatchResult(c, m, turn === 'w' ? '0-1' : '1-0', 'timeout');
          return { timeout: true, proposedResult: turn === 'w' ? '0-1' : '1-0' };
        }

        const { from, to, promotion } = req.body || {};
        let moveObj;
        try {
          moveObj = g.move({ from, to, promotion: promotion || 'q' });
        } catch {
          throw err('Illegal chess move');
        }
        if (!moveObj) throw err('Illegal chess move');

        await c.query(
          `UPDATE matches SET san = $2, fen = $3, ${ck} = $4, last_ts = NOW() WHERE id = $1`,
          [m.id, JSON.stringify(g.history()), g.fen(), remaining]
        );

        let proposed = null;
        if (g.isGameOver()) {
          if (g.isCheckmate()) {
            proposed = turn === 'w' ? '1-0' : '0-1';
            await proposeMatchResult(c, m, proposed, 'checkmate');
          } else {
            proposed = '1/2-1/2';
            const drawReason = g.isStalemate()
              ? 'stalemate'
              : g.isInsufficientMaterial()
              ? 'insufficient material'
              : g.isThreefoldRepetition()
              ? 'threefold repetition'
              : '50-move / draw rule';
            await proposeMatchResult(c, m, proposed, drawReason);
          }
        }

        return { ok: true, fen: g.fen(), san: g.history(), proposedResult: proposed };
      });
      res.json(result);
    })
  );

  app.post(
    '/api/matches/:id/draw-claim',
    moveLimiter,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'match ID');
      const code = String(req.get('x-code') || '').trim().toUpperCase();
      await tx(async (c) => {
        const m = await lockMatch(c, id);
        if (m.status !== 'live') throw err('Match is not live');
        if (code !== m.white_code && code !== m.black_code) throw err('Invalid player match code', 403);
        const actingId = code === m.white_code ? m.white_id : m.black_id;
        const pRow = await q1(
          c,
          'SELECT status FROM participants WHERE tournament_id = 1 AND student_id = $1',
          [actingId]
        );
        if (pRow?.status === 'eliminated') {
          throw err('Eliminated players cannot play or rematch — Live Spectator Mode only', 403);
        }
        const g = replayMatch(m.san);
        if (!g.isDraw()) {
          throw err('FIDE draw condition (threefold repetition, 50-move, or insufficient material) is not met; ask referee to confirm mutual draw');
        }
        await proposeMatchResult(c, m, '1/2-1/2', 'FIDE draw claim');
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/matches/:id/resign',
    moveLimiter,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'match ID');
      const code = String(req.get('x-code') || '').trim().toUpperCase();
      await tx(async (c) => {
        const m = await lockMatch(c, id);
        if (m.status !== 'live') throw err('Match is not currently live');
        const actingId =
          code === m.white_code ? m.white_id : code === m.black_code ? m.black_id : null;
        if (!actingId) throw err('Invalid player match code', 403);
        const pRow = await q1(
          c,
          'SELECT status FROM participants WHERE tournament_id = 1 AND student_id = $1',
          [actingId]
        );
        if (pRow?.status === 'eliminated') {
          throw err('Eliminated players cannot play or rematch — Live Spectator Mode only', 403);
        }
        if (code === m.white_code) {
          await proposeMatchResult(c, m, '0-1', 'resignation by White');
        } else {
          await proposeMatchResult(c, m, '1-0', 'resignation by Black');
        }
      });
      res.json({ ok: true });
    })
  );

  // Student dispute / appeal submission
  app.post(
    '/api/appeals',
    wrap(async (req, res) => {
      const { match_code, reg_no, details } = req.body || {};
      if (!reg_no || !details || String(details).trim().length < 5) {
        throw err('Register number and appeal details (min 5 characters) are required');
      }
      await tx(async (c) => {
        const stu = await q1(c, 'SELECT id, name, reg_no FROM students WHERE reg_no = $1', [
          String(reg_no).trim().toUpperCase(),
        ]);
        if (!stu) throw err('Register number not found', 404);
        let matchRow = null;
        if (match_code && String(match_code).trim()) {
          matchRow = await q1(c, 'SELECT id, match_code FROM matches WHERE match_code = $1', [
            String(match_code).trim().toUpperCase(),
          ]);
        }
        await c.query(
          `INSERT INTO fair_play_reports (match_id, match_code, reporter, reporter_role, category, details, appeal_text)
           VALUES ($1, $2, $3, 'student', 'dispute_appeal', $4, $4)`,
          [
            matchRow?.id || null,
            matchRow?.match_code || (match_code ? String(match_code).trim().toUpperCase() : null),
            `${stu.name} (${stu.reg_no})`,
            String(details).trim().slice(0, 2000),
          ]
        );
        await audit(c, stu.reg_no, 'student', 'appeal_submitted', {
          matchCode: matchRow?.match_code || match_code || null,
        });
      });
      res.status(201).json({ ok: true });
    })
  );

  // ---- Admin & Referee Endpoints
  const adminOnly = auth('admin');
  const staffOnly = auth('admin', 'referee');

  app.get(
    '/api/admin/matches',
    staffOnly,
    wrap(async (req, res) => {
      const isRef = req.user.role === 'referee';
      const sql =
        matchSelectSql.replace(
          'm.id,',
          'm.id, m.white_code, m.black_code, m.white_ms, m.black_ms,'
        ) +
        (isRef ? ' WHERE m.referee_id = $1' : '') +
        ' ORDER BY r.number DESC, m.board_no';
      const rows = (await query(sql, isRef ? [Number(req.user.refereeId || -1)] : [])).rows;
      res.json(rows);
    })
  );

  app.get(
    '/api/admin/referees',
    adminOnly,
    wrap(async (req, res) => {
      const rows = (
        await query(`
          SELECT rf.id, rf.user_id, rf.full_name, rf.department, rf.active, u.username
          FROM referees rf
          JOIN admin_users u ON u.id = rf.user_id
          ORDER BY rf.id
        `)
      ).rows;
      res.json(rows);
    })
  );

  app.post(
    '/api/admin/users',
    adminOnly,
    wrap(async (req, res) => {
      const { username, password, role, full_name, department } = req.body || {};
      const cleanUser = String(username || '').trim();
      if (!cleanUser || !password || String(password).length < 6) {
        throw err('Username and password (min 6 chars) are required');
      }
      const cleanRole = role === 'admin' ? 'admin' : 'referee';
      const user = await tx(async (c) => {
        const u = await q1(
          c,
          'INSERT INTO admin_users(username, pass_hash, role, full_name) VALUES ($1, $2, $3, $4) RETURNING id, username, role, full_name',
          [cleanUser, bcrypt.hashSync(String(password), 10), cleanRole, String(full_name || cleanUser).trim()]
        );
        let refereeId = null;
        if (cleanRole === 'referee') {
          const rf = await q1(
            c,
            'INSERT INTO referees(user_id, full_name, department) VALUES ($1, $2, $3) RETURNING id',
            [u.id, u.full_name, String(department || 'MCA').trim()]
          );
          refereeId = rf.id;
        }
        await audit(c, req.user.username, req.user.role, 'create_staff_user', {
          username: u.username,
          role: cleanRole,
          refereeId,
        });
        return { ...u, refereeId };
      });
      res.status(201).json({ ok: true, user });
    })
  );

  app.post(
    '/api/admin/students',
    adminOnly,
    wrap(async (req, res) => {
      const { name, reg_no, section, department, photo_url, verified } = req.body || {};
      const cleanName = String(name || '').trim();
      const cleanReg = String(reg_no || '').trim().toUpperCase();
      const sec = String(section || '').trim().toUpperCase();
      if (!cleanName || !cleanReg || !['A', 'B'].includes(sec)) {
        throw err('Name, register number, and section (A/B) are required');
      }
      const safePhoto = sanitizePhotoUrl(photo_url);

      const student = await tx(async (c) => {
        const t = await q1(c, 'SELECT reg_status, draw_locked, participant_cap FROM tournaments WHERE id = 1 FOR UPDATE');
        if (t.reg_status !== 'open' || t.draw_locked) {
          throw err('Cannot add students after registration is closed or draw is locked');
        }
        const countRow = await q1(c, 'SELECT COUNT(*)::int AS n FROM students');
        if (countRow.n >= t.participant_cap) {
          throw err(`Participant cap (${t.participant_cap}) reached`);
        }
        const row = await q1(
          c,
          `INSERT INTO students(name, reg_no, section_id, department, photo_url, verified, fair_play_accepted)
           SELECT $1, $2, id, $4, $5, $6, TRUE FROM sections WHERE code = $3
           RETURNING id, name, reg_no`,
          [cleanName, cleanReg, sec, String(department || 'MCA').trim(), safePhoto, verified !== false]
        );
        await audit(c, req.user.username, req.user.role, 'admin_add_student', { reg_no: row.reg_no });
        return row;
      });
      res.status(201).json({ ok: true, student });
    })
  );

  app.put(
    '/api/admin/students/:id',
    adminOnly,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'student ID');
      const { name, reg_no, section, department, photo_url, verified } = req.body || {};
      const safePhoto = photo_url !== undefined ? sanitizePhotoUrl(photo_url) : undefined;

      await tx(async (c) => {
        const t = await q1(c, 'SELECT draw_locked FROM tournaments WHERE id = 1');
        const existing = await q1(c, 'SELECT * FROM students WHERE id = $1', [id]);
        if (!existing) throw err('Student not found', 404);

        let sectionId = existing.section_id;
        if (section && ['A', 'B'].includes(String(section).toUpperCase())) {
          const secRow = await q1(c, 'SELECT id FROM sections WHERE code = $1', [
            String(section).toUpperCase(),
          ]);
          if (t.draw_locked && secRow.id !== existing.section_id) {
            throw err('Cannot change student section after tournament draw is locked');
          }
          sectionId = secRow.id;
        }
        if (t.draw_locked && verified === false) {
          throw err('Cannot unverify a student after tournament draw is locked');
        }

        await c.query(
          `UPDATE students
           SET name = COALESCE($2, name),
               reg_no = COALESCE($3, reg_no),
               section_id = $4,
               department = COALESCE($5, department),
               photo_url = $6,
               verified = COALESCE($7, verified)
           WHERE id = $1`,
          [
            id,
            name ? String(name).trim().slice(0, 120) : null,
            reg_no ? String(reg_no).trim().toUpperCase().slice(0, 40) : null,
            sectionId,
            department ? String(department).trim().slice(0, 60) : null,
            safePhoto !== undefined ? safePhoto : existing.photo_url,
            verified !== undefined ? Boolean(verified) : null,
          ]
        );
        await audit(c, req.user.username, req.user.role, 'edit_student', {
          id,
          reg_no: reg_no || existing.reg_no,
        });
      });
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/admin/students/:id',
    adminOnly,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'student ID');
      await tx(async (c) => {
        const t = await q1(c, 'SELECT reg_status, draw_locked FROM tournaments WHERE id = 1');
        if (t.reg_status !== 'open' || t.draw_locked) {
          throw err('Cannot remove students after registration closes or draw is locked');
        }
        const del = await q1(c, 'DELETE FROM students WHERE id = $1 RETURNING reg_no', [id]);
        if (!del) throw err('Student not found', 404);
        await audit(c, req.user.username, req.user.role, 'remove_student', { id, reg_no: del.reg_no });
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/import',
    adminOnly,
    upload.single('file'),
    wrap(async (req, res) => {
      const records = [];
      const pushCols = (cols) => {
        if (!cols[0] || /^(name|student)/i.test(cols[0])) return;
        records.push({
          name: cols[0],
          reg_no: cols[1],
          section: cols[2],
          department: cols[3] || 'MCA',
          photo_url: cols[4] || null,
        });
      };

      if (req.file) {
        const ext = path.extname(req.file.originalname).toLowerCase();
        if (ext === '.xlsx' || ext === '.xls') {
          const wb = new ExcelJS.Workbook();
          await wb.xlsx.load(req.file.buffer);
          const ws = wb.worksheets[0];
          if (!ws) throw err('Excel workbook has no sheets');
          ws.eachRow((row) => {
            pushCols(row.values.slice(1).map((v) => String(v ?? '').trim()));
          });
        } else {
          for (const line of req.file.buffer.toString('utf8').split(/\r?\n/)) {
            if (line.trim()) pushCols(parseCsvLine(line));
          }
        }
      } else if (req.body?.csv) {
        for (const line of String(req.body.csv).split(/\r?\n/)) {
          if (line.trim()) pushCols(parseCsvLine(line));
        }
      } else {
        throw err('Provide CSV text or upload a .csv / .xlsx file');
      }

      const summary = await tx(async (c) => {
        const t = await q1(c, 'SELECT reg_status, participant_cap FROM tournaments WHERE id = 1 FOR UPDATE');
        if (t.reg_status !== 'open') throw err('Registration is closed');
        let currentCount = (await q1(c, 'SELECT COUNT(*)::int AS n FROM students')).n;
        let imported = 0;
        const skipped = [];

        for (const rec of records) {
          const sec = String(rec.section || '').trim().toUpperCase();
          const reg = String(rec.reg_no || '').trim().toUpperCase();
          const name = String(rec.name || '').trim();
          if (!name || !reg || !['A', 'B'].includes(sec)) {
            skipped.push(`${name || '?'} (${reg || '?'}) - invalid fields`);
            continue;
          }
          if (currentCount >= t.participant_cap) {
            skipped.push(`${name} (${reg}) - participant cap reached`);
            continue;
          }
          let safePhoto = null;
          try {
            safePhoto = sanitizePhotoUrl(rec.photo_url);
          } catch {
            safePhoto = null;
          }
          const ins = await c.query(
            `INSERT INTO students(name, reg_no, section_id, department, photo_url, verified, fair_play_accepted)
             SELECT $1, $2, id, $4, $5, TRUE, TRUE FROM sections WHERE code = $3
             ON CONFLICT (reg_no) DO NOTHING
             RETURNING id`,
            [name.slice(0, 120), reg.slice(0, 40), sec, String(rec.department || 'MCA').slice(0, 60), safePhoto]
          );
          if (ins.rows.length > 0) {
            imported++;
            currentCount++;
          } else {
            skipped.push(`${name} (${reg}) - duplicate register number`);
          }
        }

        await audit(c, req.user.username, req.user.role, 'import_students', {
          imported,
          skipped: skipped.length,
        });
        return { imported, skipped };
      });

      res.json(summary);
    })
  );

  app.post(
    '/api/admin/verify',
    adminOnly,
    wrap(async (req, res) => {
      const { all, ids, verified = true } = req.body || {};
      await tx(async (c) => {
        if (all) {
          await c.query('UPDATE students SET verified = $1', [Boolean(verified)]);
        } else if (Array.isArray(ids) && ids.length) {
          await c.query('UPDATE students SET verified = $1 WHERE id = ANY($2::int[])', [
            Boolean(verified),
            ids.map((v) => parsePositiveId(v, 'student ID')),
          ]);
        } else {
          throw err('Specify all:true or ids array');
        }
        await audit(c, req.user.username, req.user.role, 'verify_students', {
          all: Boolean(all),
          ids,
          verified: Boolean(verified),
        });
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/settings',
    adminOnly,
    wrap(async (req, res) => {
      const { participant_cap, time_minutes, name } = req.body || {};
      await tx(async (c) => {
        const t = await q1(c, 'SELECT * FROM tournaments WHERE id = 1');
        const currentStudents = (await q1(c, 'SELECT COUNT(*)::int AS n FROM students')).n;
        const newCap =
          participant_cap !== undefined ? Number(participant_cap) : t.participant_cap;
        if (!Number.isInteger(newCap) || newCap < Math.max(2, currentStudents)) {
          throw err(`Participant cap must be at least ${Math.max(2, currentStudents)}`);
        }
        let newTimeMs = t.time_ms;
        if (time_minutes !== undefined) {
          if (t.draw_locked) throw err('Cannot change time control after tournament has started');
          const mins = Number(time_minutes);
          if (!Number.isFinite(mins) || mins < 1 || mins > 120) {
            throw err('Time control must be between 1 and 120 minutes');
          }
          newTimeMs = Math.round(mins * 60000);
        }
        await c.query(
          'UPDATE tournaments SET participant_cap = $1, time_ms = $2, name = COALESCE($3, name) WHERE id = 1',
          [newCap, newTimeMs, name ? String(name).trim().slice(0, 120) : null]
        );
        await audit(c, req.user.username, req.user.role, 'update_settings', {
          participant_cap: newCap,
          time_ms: newTimeMs,
        });
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/registration',
    adminOnly,
    wrap(async (req, res) => {
      const status = req.body?.status === 'open' ? 'open' : 'closed';
      await tx(async (c) => {
        const t = await q1(c, 'SELECT draw_locked FROM tournaments WHERE id = 1');
        if (t.draw_locked) throw err('Cannot reopen registration after tournament has started');
        await c.query('UPDATE tournaments SET reg_status = $1 WHERE id = 1', [status]);
        await audit(c, req.user.username, req.user.role, 'set_registration_status', { status });
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/draw',
    adminOnly,
    wrap(async (req, res) => {
      const out = await tx(async (c) => {
        const t = await q1(c, 'SELECT * FROM tournaments WHERE id = 1 FOR UPDATE');
        if (t.draw_locked) throw err('Draw is locked because the tournament has already started');
        if (t.reg_status !== 'closed') throw err('Close registration before generating the draw');

        const startedMatch = await q1(
          c,
          "SELECT 1 AS x FROM matches WHERE status <> 'scheduled' AND NOT is_bye"
        );
        if (startedMatch) throw err('Redraw is disabled once matches have started');

        const isRedraw = Boolean(await q1(c, 'SELECT 1 AS x FROM rounds'));
        await c.query('DELETE FROM rounds');
        await c.query('DELETE FROM participants');
        await c.query(
          'INSERT INTO participants(tournament_id, student_id) SELECT 1, id FROM students WHERE verified = TRUE'
        );

        const active = await getActiveParticipants(c);
        if (active.length < 2) throw err('At least 2 verified students are required for the draw');
        if (active.length > t.participant_cap) {
          throw err(`Verified players (${active.length}) exceed participant cap (${t.participant_cap})`);
        }

        const { label, seed } = await createRoundMatches(c, 1, active, true, t.time_ms);
        await c.query(
          "UPDATE tournaments SET status = 'drawn', champion_id = NULL, runner_up_id = NULL, countdown_target_at = NULL, countdown_scope = NULL WHERE id = 1"
        );
        await audit(c, req.user.username, req.user.role, isRedraw ? 'redraw_bracket' : 'generate_draw', {
          players: active.length,
          label,
          seed,
        });
        return { players: active.length, label, seed, isRedraw };
      });
      res.json(out);
    })
  );

  // ---- Admin 10-to-1 Reverse Countdown Start
  app.post(
    '/api/admin/countdown/start',
    staffOnly,
    wrap(async (req, res) => {
      const { scope = 'round', matchId, seconds = 10, autoAssignReferee = false } = req.body || {};
      const secs = Math.min(30, Math.max(1, Number(seconds) || 10));
      const cleanScope = scope === 'match' && matchId ? `match:${parsePositiveId(matchId, 'match ID')}` : 'round';

      if (req.user.role !== 'admin' && cleanScope === 'round') {
        throw err('Only admin can launch a full-round countdown', 403);
      }

      const info = await tx(async (c) => {
        const t = await q1(c, 'SELECT countdown_target_at FROM tournaments WHERE id = 1 FOR UPDATE');
        if (t.countdown_target_at && new Date(t.countdown_target_at).getTime() > Date.now()) {
          throw err('A countdown is already running');
        }

        let candidates = [];
        if (cleanScope.startsWith('match:')) {
          const mId = Number(cleanScope.split(':')[1]);
          const m = await lockMatch(c, mId);
          if (m.status !== 'scheduled' || m.is_bye) throw err('Selected match cannot be started');
          if (req.user.role === 'referee' && m.referee_id !== req.user.refereeId) {
            throw err('You are not the assigned referee for this match', 403);
          }
          candidates = [m];
        } else {
          candidates = (
            await c.query(
              `SELECT m.* FROM matches m
               JOIN rounds r ON r.id = m.round_id
               WHERE r.number = (SELECT MAX(number) FROM rounds)
                 AND m.status = 'scheduled' AND NOT m.is_bye
               ORDER BY m.board_no FOR UPDATE`
            )
          ).rows;
          if (!candidates.length) {
            throw err('No scheduled matches in the current round to start');
          }
        }

        // Optionally auto-assign available/default arbiter referee if requested by admin
        const unassigned = candidates.filter((m) => !m.referee_id);
        if (unassigned.length > 0) {
          if (!autoAssignReferee || req.user.role !== 'admin') {
            throw err(`${unassigned.length} match(es) still need an assigned referee before starting`);
          }
          let refs = (await c.query('SELECT id FROM referees WHERE active = TRUE ORDER BY id')).rows;
          if (refs.length === 0) {
            // Create an official Chief Arbiter referee entry linked to the current admin if no separate referees exist
            const existingRef = await q1(c, 'SELECT id FROM referees WHERE user_id = $1', [req.user.id]);
            if (existingRef) {
              refs = [existingRef];
            } else {
              const created = await q1(
                c,
                'INSERT INTO referees(user_id, full_name, department) VALUES ($1, $2, $3) RETURNING id',
                [req.user.id, req.user.fullName || req.user.username, 'MCA']
              );
              refs = [created];
            }
          }
          for (let i = 0; i < unassigned.length; i++) {
            const refId = refs[i % refs.length].id;
            await c.query('UPDATE matches SET referee_id = $2 WHERE id = $1', [unassigned[i].id, refId]);
          }
        }

        const targetIso = new Date(Date.now() + secs * 1000).toISOString();
        await c.query(
          'UPDATE tournaments SET countdown_target_at = $1, countdown_scope = $2, countdown_started_by = $3 WHERE id = 1',
          [targetIso, cleanScope, req.user.username]
        );
        await audit(c, req.user.username, req.user.role, 'countdown_initiated', {
          scope: cleanScope,
          seconds: secs,
          matchCount: candidates.length,
        });

        return {
          countdown_target_at: targetIso,
          countdown_scope: cleanScope,
          seconds: secs,
          matchCount: candidates.length,
        };
      });

      res.json({ ok: true, ...info });
    })
  );

  app.post(
    '/api/admin/countdown/cancel',
    staffOnly,
    wrap(async (req, res) => {
      await tx(async (c) => {
        await c.query(
          'UPDATE tournaments SET countdown_target_at = NULL, countdown_scope = NULL, countdown_started_by = NULL WHERE id = 1'
        );
        await audit(c, req.user.username, req.user.role, 'countdown_cancelled', {});
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/matches/:id/schedule',
    adminOnly,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'match ID');
      const { referee_id, scheduled_at } = req.body || {};
      await tx(async (c) => {
        const m = await lockMatch(c, id);
        if (m.status === 'confirmed') throw err('Cannot modify a confirmed match');
        if (referee_id !== undefined && referee_id !== null && referee_id !== '') {
          const rf = await q1(c, 'SELECT id FROM referees WHERE id = $1', [
            parsePositiveId(referee_id, 'referee ID'),
          ]);
          if (!rf) throw err('Referee not found', 404);
        }
        await c.query(
          'UPDATE matches SET referee_id = COALESCE($2, referee_id), scheduled_at = COALESCE($3, scheduled_at) WHERE id = $1',
          [
            id,
            referee_id ? parsePositiveId(referee_id, 'referee ID') : null,
            scheduled_at ? new Date(scheduled_at).toISOString() : null,
          ]
        );
        await audit(c, req.user.username, req.user.role, 'schedule_match', {
          matchCode: m.match_code,
          referee_id,
          scheduled_at,
        });
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/matches/:id/referee',
    adminOnly,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'match ID');
      const refId = parsePositiveId(req.body?.referee_id, 'referee ID');
      await tx(async (c) => {
        const m = await lockMatch(c, id);
        const rf = await q1(c, 'SELECT id FROM referees WHERE id = $1', [refId]);
        if (!rf) throw err('Referee not found', 404);
        await c.query('UPDATE matches SET referee_id = $2 WHERE id = $1', [id, refId]);
        await audit(c, req.user.username, req.user.role, 'assign_referee', {
          matchCode: m.match_code,
          refereeId: refId,
        });
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/matches/:id/start',
    staffOnly,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'match ID');
      await tx(async (c) => {
        const m = await lockMatch(c, id);
        if (m.status !== 'scheduled' || m.is_bye) throw err('Match cannot be started');
        if (!m.referee_id) throw err('Assign a referee before starting the match');
        if (req.user.role === 'referee' && m.referee_id !== req.user.refereeId) {
          throw err('You are not the assigned referee for this match', 403);
        }
        const conflict = await q1(
          c,
          `SELECT match_code FROM matches
           WHERE status IN ('live', 'awaiting') AND id <> $1
             AND (white_id IN ($2, $3) OR black_id IN ($2, $3))`,
          [m.id, m.white_id, m.black_id]
        );
        if (conflict) {
          throw err(`A player is already active in another live match (${conflict.match_code})`);
        }
        await c.query("UPDATE matches SET status = 'live', last_ts = NOW() WHERE id = $1", [m.id]);
        await c.query("UPDATE tournaments SET draw_locked = TRUE, status = 'running' WHERE id = 1");
        await audit(c, req.user.username, req.user.role, 'start_match', { matchCode: m.match_code });
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/matches/:id/confirm',
    staffOnly,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'match ID');
      const { result, reason } = req.body || {};
      if (!['1-0', '0-1', '1/2-1/2'].includes(result)) {
        throw err('Result must be 1-0, 0-1, or 1/2-1/2');
      }
      const outcome = await tx(async (c) => {
        const m = await lockMatch(c, id);
        if (!['awaiting', 'live', 'disputed'].includes(m.status)) {
          throw err('Match is not open for result confirmation');
        }
        if (req.user.role === 'referee' && m.referee_id !== req.user.refereeId) {
          throw err('Only the assigned referee or an admin can confirm this match', 403);
        }
        const isOverride = m.status === 'live' || m.proposed_result !== result;
        if (isOverride && (!reason || !String(reason).trim())) {
          throw err('A written reason is required when manually entering or overriding a result');
        }

        const pgn = replayMatch(m.san).pgn();
        await c.query(
          'INSERT INTO match_results(match_id, stage, result, reported_by, reason, pgn) VALUES ($1, $2, $3, $4, $5, $6)',
          [m.id, m.stage, result, req.user.username, reason ? String(reason).trim() : m.reason, pgn]
        );
        await audit(c, req.user.username, req.user.role, 'confirm_match_result', {
          matchCode: m.match_code,
          stage: m.stage,
          result,
          reason: reason || m.reason,
          override: isOverride,
        });

        if (result === '1/2-1/2' && m.stage < 2) {
          let nextWhite = m.black_id;
          let nextBlack = m.white_id;
          let nextWhiteCode = m.black_code;
          let nextBlackCode = m.white_code;
          let nextWhiteMs = 300000;
          let nextBlackMs = 300000;

          if (m.stage === 1) {
            if (crypto.randomInt(2) === 1) {
              [nextWhite, nextBlack, nextWhiteCode, nextBlackCode] = [
                nextBlack,
                nextWhite,
                nextBlackCode,
                nextWhiteCode,
              ];
            }
            nextBlackMs = 240000;
            await audit(c, 'system', 'system', 'armageddon_tiebreak_started', {
              matchCode: m.match_code,
              whiteId: nextWhite,
              blackId: nextBlack,
            });
          }

          await c.query(
            `UPDATE matches
             SET white_id = $2, black_id = $3, white_code = $4, black_code = $5,
                 san = '[]'::jsonb, fen = $6, white_ms = $7, black_ms = $8,
                 stage = stage + 1, status = 'live', last_ts = NOW(),
                 proposed_result = NULL, reason = NULL
             WHERE id = $1`,
            [m.id, nextWhite, nextBlack, nextWhiteCode, nextBlackCode, new Chess().fen(), nextWhiteMs, nextBlackMs]
          );
          return { tiebreakStarted: true, stage: m.stage + 1 };
        }

        const winnerId = result === '1-0' ? m.white_id : m.black_id;
        const loserId = winnerId === m.white_id ? m.black_id : m.white_id;
        const roundRow = await q1(c, 'SELECT number FROM rounds WHERE id = $1', [m.round_id]);

        await c.query(
          "UPDATE matches SET status = 'confirmed', winner_id = $2, proposed_result = $3 WHERE id = $1",
          [m.id, winnerId, result]
        );
        await c.query(
          "UPDATE participants SET status = 'eliminated', eliminated_round = $2 WHERE student_id = $1",
          [loserId, roundRow?.number || null]
        );

        await advanceRoundIfReady(c, loserId);
        return { confirmed: true, winnerId, loserId };
      });
      res.json(outcome);
    })
  );

  // ---- Fair Play Reports & Dispute Resolution
  app.post(
    '/api/matches/:id/report',
    staffOnly,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'match ID');
      const { category, details } = req.body || {};
      if (!details || String(details).trim().length < 5) {
        throw err('Please describe the observation in at least 5 characters');
      }
      await tx(async (c) => {
        const m = await lockMatch(c, id);
        await c.query(
          `INSERT INTO fair_play_reports(match_id, match_code, reporter, reporter_role, category, details)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            m.id,
            m.match_code,
            req.user.username,
            req.user.role,
            ['suspicious_activity', 'device_violation', 'external_assistance', 'dispute_appeal', 'other'].includes(category)
              ? category
              : 'suspicious_activity',
            String(details).trim().slice(0, 2000),
          ]
        );
        await audit(c, req.user.username, req.user.role, 'fair_play_report_filed', {
          matchCode: m.match_code,
          category: category || 'suspicious_activity',
        });
      });
      res.status(201).json({ ok: true });
    })
  );

  app.get(
    '/api/admin/reports',
    staffOnly,
    wrap(async (req, res) => {
      const rows = (
        await query(`
          SELECT fp.*, m.status AS match_status
          FROM fair_play_reports fp
          LEFT JOIN matches m ON m.id = fp.match_id
          ORDER BY fp.id DESC
        `)
      ).rows;
      res.json(rows);
    })
  );

  app.post(
    '/api/admin/reports/:id/resolve',
    adminOnly,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'report ID');
      const { status, resolution } = req.body || {};
      if (!['investigating', 'resolved', 'dismissed'].includes(status)) {
        throw err('Invalid status');
      }
      if (!resolution || !String(resolution).trim()) {
        throw err('Resolution notes are required');
      }
      await tx(async (c) => {
        const row = await q1(
          c,
          `UPDATE fair_play_reports
           SET status = $2, resolution = $3, resolved_by = $4, updated_at = NOW()
           WHERE id = $1 RETURNING *`,
          [id, status, String(resolution).trim().slice(0, 2000), req.user.username]
        );
        if (!row) throw err('Report not found', 404);
        await audit(c, req.user.username, req.user.role, 'resolve_fair_play_report', {
          reportId: id,
          status,
          resolution: String(resolution).trim(),
        });
      });
      res.json({ ok: true });
    })
  );

  // ---- Team Championship (A Section vs B Section)
  async function getTeamPayload(includeCodes = false) {
    const team = await q1({ query }, 'SELECT * FROM team_championship WHERE id = 1');
    const players = (
      await query(`
        SELECT tp.board_no, sc.code AS section, tp.student_id, tp.result, s.name, s.reg_no, s.photo_url
        FROM team_players tp
        JOIN sections sc ON sc.id = tp.section_id
        JOIN students s ON s.id = tp.student_id
        WHERE tp.team_id = 1
        ORDER BY tp.board_no, sc.code
      `)
    ).rows;

    const codeCols = includeCodes ? ', tm.white_code, tm.black_code' : '';
    const boards = (
      await query(`
        SELECT
          tm.id, tm.board_no, tm.is_tiebreak, tm.match_code, tm.white_section,
          tm.referee_id, rf.full_name AS referee_name,
          tm.status, tm.san, tm.fen, tm.white_ms, tm.black_ms, tm.last_ts,
          tm.proposed_result, tm.result, tm.reason,
          tm.a_student_id, a.name AS a_name, a.reg_no AS a_reg, a.photo_url AS a_photo,
          tm.b_student_id, b.name AS b_name, b.reg_no AS b_reg, b.photo_url AS b_photo
          ${codeCols}
        FROM team_matches tm
        JOIN students a ON a.id = tm.a_student_id
        JOIN students b ON b.id = tm.b_student_id
        LEFT JOIN referees rf ON rf.id = tm.referee_id
        WHERE tm.team_id = 1
        ORDER BY tm.is_tiebreak, tm.board_no
      `)
    ).rows;

    return { team, players, boards };
  }

  app.get('/api/team', wrap(async (req, res) => res.json(await getTeamPayload(false))));
  app.get('/api/team/admin', staffOnly, wrap(async (req, res) => res.json(await getTeamPayload(true))));

  app.get(
    '/api/team/match/:id',
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'team match ID');
      const b = await q1(
        { query },
        `SELECT
          tm.id, tm.board_no, tm.is_tiebreak, tm.match_code, tm.white_section,
          tm.status, tm.san, tm.fen, tm.white_ms, tm.black_ms, tm.last_ts,
          tm.proposed_result, tm.result, tm.reason,
          tm.a_student_id, a.name AS a_name, a.reg_no AS a_reg,
          tm.b_student_id, b.name AS b_name, b.reg_no AS b_reg,
          rf.full_name AS referee_name
         FROM team_matches tm
         JOIN students a ON a.id = tm.a_student_id
         JOIN students b ON b.id = tm.b_student_id
         LEFT JOIN referees rf ON rf.id = tm.referee_id
         WHERE tm.id = $1`,
        [id]
      );
      if (!b) throw err('Team match not found', 404);
      const g = replayMatch(b.san);
      res.json({ ...b, now: Date.now(), pgn: g.pgn(), turn: g.turn(), inCheck: g.inCheck(), canClaimDraw: g.isDraw() });
    })
  );

  app.post(
    '/api/admin/team/config',
    adminOnly,
    wrap(async (req, res) => {
      const size = Number(req.body?.team_size);
      const name = req.body?.name;
      if (!Number.isInteger(size) || size < 1 || size > 30) {
        throw err('Team size must be between 1 and 30 boards');
      }
      await tx(async (c) => {
        const t = await q1(c, 'SELECT status FROM team_championship WHERE id = 1');
        if (['live', 'tiebreak', 'complete'].includes(t.status)) {
          throw err('Cannot change team size after Team Championship matches have begun');
        }
        await c.query(
          'UPDATE team_championship SET team_size = $1, name = COALESCE($2, name), updated_at = NOW() WHERE id = 1',
          [size, name ? String(name).trim().slice(0, 120) : null]
        );
        await audit(c, req.user.username, req.user.role, 'team_config_updated', { team_size: size });
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/team/lineup',
    adminOnly,
    wrap(async (req, res) => {
      const { a_ids, b_ids } = req.body || {};
      await tx(async (c) => {
        const tc = await q1(c, 'SELECT team_size, status FROM team_championship WHERE id = 1 FOR UPDATE');
        if (['live', 'tiebreak', 'complete'].includes(tc.status)) {
          throw err('Team lineup is locked once matches are live');
        }
        if (!Array.isArray(a_ids) || !Array.isArray(b_ids) || a_ids.length !== tc.team_size || b_ids.length !== tc.team_size) {
          throw err(`Select exactly ${tc.team_size} players from Section A and ${tc.team_size} from Section B`);
        }
        const aNums = a_ids.map((v) => parsePositiveId(v, 'Section A student ID'));
        const bNums = b_ids.map((v) => parsePositiveId(v, 'Section B student ID'));
        if (new Set(aNums).size !== aNums.length || new Set(bNums).size !== bNums.length) {
          throw err('Duplicate players in lineup are not allowed');
        }

        const secA = await q1(c, "SELECT id FROM sections WHERE code = 'A'");
        const secB = await q1(c, "SELECT id FROM sections WHERE code = 'B'");
        const aCheck = (
          await c.query('SELECT id FROM students WHERE id = ANY($1::int[]) AND section_id = $2', [aNums, secA.id])
        ).rows;
        const bCheck = (
          await c.query('SELECT id FROM students WHERE id = ANY($1::int[]) AND section_id = $2', [bNums, secB.id])
        ).rows;
        if (aCheck.length !== tc.team_size || bCheck.length !== tc.team_size) {
          throw err('All selected players must belong to their respective section');
        }

        await c.query('DELETE FROM team_matches WHERE team_id = 1');
        await c.query('DELETE FROM team_players WHERE team_id = 1');

        const tRow = await q1(c, 'SELECT time_ms FROM tournaments WHERE id = 1');
        const initialFen = new Chess().fen();

        for (let i = 0; i < tc.team_size; i++) {
          const boardNo = i + 1;
          const aId = aNums[i];
          const bId = bNums[i];
          await c.query(
            'INSERT INTO team_players(team_id, board_no, section_id, student_id) VALUES (1, $1, $2, $3)',
            [boardNo, secA.id, aId]
          );
          await c.query(
            'INSERT INTO team_players(team_id, board_no, section_id, student_id) VALUES (1, $1, $2, $3)',
            [boardNo, secB.id, bId]
          );
          const whiteSec = boardNo % 2 === 1 ? 'A' : 'B';
          await c.query(
            `INSERT INTO team_matches(
              team_id, board_no, is_tiebreak, match_code, a_student_id, b_student_id,
              white_section, fen, white_ms, black_ms, white_code, black_code
            ) VALUES (1, $1, FALSE, $2, $3, $4, $5, $6, $7, $7, $8, $9)`,
            [
              boardNo,
              `TEAM-B${String(boardNo).padStart(2, '0')}`,
              aId,
              bId,
              whiteSec,
              initialFen,
              tRow.time_ms,
              hexCode(),
              hexCode(),
            ]
          );
        }

        await c.query(
          "UPDATE team_championship SET status = 'locked', a_score = 0, b_score = 0, winner_section = NULL, tiebreak_note = NULL, updated_at = NOW() WHERE id = 1"
        );
        await audit(c, req.user.username, req.user.role, 'team_lineup_confirmed', {
          team_size: tc.team_size,
          a_ids: aNums,
          b_ids: bNums,
        });
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/team/matches/:id/referee',
    adminOnly,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'team match ID');
      const refId = parsePositiveId(req.body?.referee_id, 'referee ID');
      await tx(async (c) => {
        const rf = await q1(c, 'SELECT id FROM referees WHERE id = $1', [refId]);
        if (!rf) throw err('Referee not found', 404);
        await c.query('UPDATE team_matches SET referee_id = $2 WHERE id = $1', [id, refId]);
        await audit(c, req.user.username, req.user.role, 'team_assign_referee', {
          teamMatchId: id,
          refereeId: refId,
        });
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/team/matches/:id/start',
    staffOnly,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'team match ID');
      await tx(async (c) => {
        const tm = await q1(c, 'SELECT * FROM team_matches WHERE id = $1 FOR UPDATE', [id]);
        if (!tm) throw err('Team board not found', 404);
        if (tm.status !== 'scheduled') throw err('Board already started or finished');
        if (!tm.referee_id) throw err('Assign a referee before starting this team board');
        if (req.user.role === 'referee' && tm.referee_id !== req.user.refereeId) {
          throw err('Not assigned to this board', 403);
        }
        await c.query("UPDATE team_matches SET status = 'live', last_ts = NOW() WHERE id = $1", [id]);
        await c.query(
          "UPDATE team_championship SET status = CASE WHEN status = 'locked' THEN 'live' ELSE status END, updated_at = NOW() WHERE id = 1"
        );
        await audit(c, req.user.username, req.user.role, 'team_board_started', {
          matchCode: tm.match_code,
        });
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/team/matches/:id/move',
    moveLimiter,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'team match ID');
      const code = String(req.get('x-code') || '').trim().toUpperCase();
      const out = await tx(async (c) => {
        const tm = await q1(c, 'SELECT * FROM team_matches WHERE id = $1 FOR UPDATE', [id]);
        if (!tm) throw err('Team board not found', 404);
        if (tm.status !== 'live') throw err('Board is not live');

        const g = replayMatch(tm.san);
        const turn = g.turn();
        const expected = turn === 'w' ? tm.white_code : tm.black_code;
        if (!code || code !== expected) throw err('Invalid match code or not your turn', 403);

        const ck = clockKeyForSan(tm.san);
        const elapsed = tm.last_ts ? Date.now() - new Date(tm.last_ts).getTime() : 0;
        const left = tm[ck] - elapsed;
        if (left <= 0) {
          await c.query(
            `UPDATE team_matches SET ${ck} = 0, status = 'awaiting', proposed_result = $2, reason = 'timeout' WHERE id = $1`,
            [tm.id, turn === 'w' ? '0-1' : '1-0']
          );
          return { timeout: true };
        }

        const { from, to, promotion } = req.body || {};
        try {
          g.move({ from, to, promotion: promotion || 'q' });
        } catch {
          throw err('Illegal chess move');
        }

        await c.query(
          `UPDATE team_matches SET san = $2, fen = $3, ${ck} = $4, last_ts = NOW() WHERE id = $1`,
          [tm.id, JSON.stringify(g.history()), g.fen(), left]
        );
        if (g.isGameOver()) {
          const prop = g.isCheckmate() ? (turn === 'w' ? '1-0' : '0-1') : '1/2-1/2';
          await c.query(
            "UPDATE team_matches SET status = 'awaiting', proposed_result = $2, reason = $3 WHERE id = $1",
            [tm.id, prop, g.isCheckmate() ? 'checkmate' : 'draw rule']
          );
        }
        return { ok: true, fen: g.fen(), san: g.history() };
      });
      res.json(out);
    })
  );

  app.post(
    '/api/team/matches/:id/resign',
    moveLimiter,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'team match ID');
      const code = String(req.get('x-code') || '').trim().toUpperCase();
      await tx(async (c) => {
        const tm = await q1(c, 'SELECT * FROM team_matches WHERE id = $1 FOR UPDATE', [id]);
        if (!tm || tm.status !== 'live') throw err('Team board not live');
        if (code === tm.white_code) {
          await c.query(
            "UPDATE team_matches SET status = 'awaiting', proposed_result = '0-1', reason = 'resignation by White' WHERE id = $1",
            [id]
          );
        } else if (code === tm.black_code) {
          await c.query(
            "UPDATE team_matches SET status = 'awaiting', proposed_result = '1-0', reason = 'resignation by Black' WHERE id = $1",
            [id]
          );
        } else {
          throw err('Invalid match code', 403);
        }
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/team/matches/:id/confirm',
    staffOnly,
    wrap(async (req, res) => {
      const id = parsePositiveId(req.params.id, 'team match ID');
      const { result, reason } = req.body || {};
      if (!['1-0', '0-1', '1/2-1/2'].includes(result)) {
        throw err('Result must be 1-0, 0-1, or 1/2-1/2');
      }

      const out = await tx(async (c) => {
        const tm = await q1(c, 'SELECT * FROM team_matches WHERE id = $1 FOR UPDATE', [id]);
        if (!tm) throw err('Team board not found', 404);
        if (tm.status === 'confirmed') throw err('Board already confirmed');
        if (req.user.role === 'referee' && tm.referee_id !== req.user.refereeId) {
          throw err('Not assigned to this board', 403);
        }
        const isOverride = tm.status !== 'awaiting' || tm.proposed_result !== result;
        if (isOverride && (!reason || !String(reason).trim())) {
          throw err('Provide a reason when confirming or overriding a board result');
        }

        await c.query(
          "UPDATE team_matches SET status = 'confirmed', result = $2, proposed_result = $2, reason = COALESCE($3, reason) WHERE id = $1",
          [tm.id, result, reason ? String(reason).trim() : null]
        );

        let aPts = 0.5;
        let bPts = 0.5;
        if (result !== '1/2-1/2') {
          const whiteWon = result === '1-0';
          const aWon = (whiteWon && tm.white_section === 'A') || (!whiteWon && tm.white_section === 'B');
          aPts = aWon ? 1 : 0;
          bPts = aWon ? 0 : 1;
        }

        if (!tm.is_tiebreak) {
          const secA = await q1(c, "SELECT id FROM sections WHERE code = 'A'");
          const secB = await q1(c, "SELECT id FROM sections WHERE code = 'B'");
          await c.query(
            'UPDATE team_players SET result = $1 WHERE team_id = 1 AND board_no = $2 AND section_id = $3',
            [aPts, tm.board_no, secA.id]
          );
          await c.query(
            'UPDATE team_players SET result = $1 WHERE team_id = 1 AND board_no = $2 AND section_id = $3',
            [bPts, tm.board_no, secB.id]
          );

          const sums = await q1(
            c,
            `SELECT
              COALESCE(SUM(CASE WHEN sc.code = 'A' THEN tp.result ELSE 0 END), 0)::numeric(5,1) AS a_score,
              COALESCE(SUM(CASE WHEN sc.code = 'B' THEN tp.result ELSE 0 END), 0)::numeric(5,1) AS b_score
             FROM team_players tp
             JOIN sections sc ON sc.id = tp.section_id
             WHERE tp.team_id = 1`
          );

          const openRegular = await q1(
            c,
            "SELECT 1 AS x FROM team_matches WHERE team_id = 1 AND is_tiebreak = FALSE AND status <> 'confirmed'"
          );

          if (!openRegular) {
            const aScore = Number(sums.a_score);
            const bScore = Number(sums.b_score);
            if (aScore !== bScore) {
              const winner = aScore > bScore ? 'A' : 'B';
              await c.query(
                "UPDATE team_championship SET a_score = $1, b_score = $2, winner_section = $3, status = 'complete', updated_at = NOW() WHERE id = 1",
                [aScore, bScore, winner]
              );
              await audit(c, req.user.username, req.user.role, 'team_champion_decided', {
                aScore,
                bScore,
                winner,
              });
            } else {
              const b1 = await q1(
                c,
                'SELECT a_student_id, b_student_id, referee_id FROM team_matches WHERE team_id = 1 AND board_no = 1 AND is_tiebreak = FALSE'
              );
              const whiteSec = crypto.randomInt(2) === 0 ? 'A' : 'B';
              await c.query(
                `INSERT INTO team_matches(
                  team_id, board_no, is_tiebreak, match_code, a_student_id, b_student_id,
                  white_section, referee_id, status, fen, white_ms, black_ms, white_code, black_code
                ) VALUES (1, 99, TRUE, 'TEAM-TB1', $1, $2, $3, $4, 'scheduled', $5, 300000, 300000, $6, $7)`,
                [b1.a_student_id, b1.b_student_id, whiteSec, b1.referee_id, new Chess().fen(), hexCode(), hexCode()]
              );
              await c.query(
                "UPDATE team_championship SET a_score = $1, b_score = $2, status = 'tiebreak', tiebreak_note = 'Scores tied — 5-minute Blitz Tiebreak Match (Board 1) created', updated_at = NOW() WHERE id = 1",
                [aScore, bScore]
              );
              await audit(c, 'system', 'system', 'team_tiebreak_created', { aScore, bScore, whiteSec });
            }
          } else {
            await c.query(
              'UPDATE team_championship SET a_score = $1, b_score = $2, updated_at = NOW() WHERE id = 1',
              [Number(sums.a_score), Number(sums.b_score)]
            );
          }
        } else {
          if (result === '1/2-1/2') {
            const nextWhite = tm.white_section === 'A' ? 'B' : 'A';
            await c.query(
              `UPDATE team_matches
               SET white_section = $2, san = '[]'::jsonb, fen = $3, white_ms = 300000, black_ms = 300000,
                   status = 'live', last_ts = NOW(), proposed_result = NULL, result = NULL, reason = NULL
               WHERE id = $1`,
              [tm.id, nextWhite, new Chess().fen()]
            );
            await audit(c, 'system', 'system', 'team_tiebreak_rematch', { nextWhite });
            return { tiebreakRematch: true };
          }
          const winner = aPts > bPts ? 'A' : 'B';
          await c.query(
            "UPDATE team_championship SET winner_section = $1, status = 'complete', tiebreak_note = $2, updated_at = NOW() WHERE id = 1",
            [winner, `Decided by Tiebreak Blitz Match (${result})`]
          );
          await audit(c, req.user.username, req.user.role, 'team_tiebreak_decided', { winner, result });
        }

        await audit(c, req.user.username, req.user.role, 'team_board_confirmed', {
          matchCode: tm.match_code,
          result,
          reason: reason || null,
        });
        return { ok: true };
      });
      res.json(out);
    })
  );

  // ---- Audit Logs, Reset & Exports
  app.get(
    '/api/admin/audit',
    adminOnly,
    wrap(async (req, res) => {
      const rows = (await query('SELECT * FROM audit_logs ORDER BY id ASC')).rows;
      let prev = 'GENESIS';
      let chainValid = true;
      for (const row of rows) {
        const expected = crypto
          .createHash('sha256')
          .update(prev + canonicalJson({ actor: row.actor, actorRole: row.actor_role, action: row.action, details: row.details }))
          .digest('hex');
        if (row.prev_hash !== prev || row.hash !== expected) {
          chainValid = false;
        }
        prev = row.hash;
      }
      res.json({ chainValid, logs: rows.slice().reverse().slice(0, 500) });
    })
  );

  app.post(
    '/api/admin/reset',
    adminOnly,
    wrap(async (req, res) => {
      if (req.body?.confirm !== 'RESET TOURNAMENT') {
        throw err('Type RESET TOURNAMENT exactly to confirm reset');
      }
      await tx(async (c) => {
        await c.query('DELETE FROM rounds');
        await c.query('DELETE FROM participants');
        await c.query('DELETE FROM team_matches WHERE team_id = 1');
        await c.query('DELETE FROM team_players WHERE team_id = 1');
        await c.query(
          "UPDATE team_championship SET status = 'setup', a_score = 0, b_score = 0, winner_section = NULL, tiebreak_note = NULL, updated_at = NOW() WHERE id = 1"
        );
        await c.query(
          "UPDATE tournaments SET draw_locked = FALSE, status = 'setup', champion_id = NULL, runner_up_id = NULL, reg_status = 'open', countdown_target_at = NULL, countdown_scope = NULL, countdown_started_by = NULL WHERE id = 1"
        );
        await audit(c, req.user.username, req.user.role, 'reset_tournament', { confirmed: true });
      });
      res.json({ ok: true });
    })
  );

  app.get(
    '/api/admin/export.csv',
    adminOnly,
    wrap(async (req, res) => {
      const rows = (
        await query(`
          SELECT r.number AS round, r.label AS round_label, m.match_code,
                 w.name AS white_name, w.reg_no AS white_reg, wx.code AS white_sec,
                 b.name AS black_name, b.reg_no AS black_reg, bx.code AS black_sec,
                 m.status, m.proposed_result, win.name AS winner_name
          FROM matches m
          JOIN rounds r ON r.id = m.round_id
          JOIN students w ON w.id = m.white_id
          JOIN sections wx ON wx.id = w.section_id
          LEFT JOIN students b ON b.id = m.black_id
          LEFT JOIN sections bx ON bx.id = b.section_id
          LEFT JOIN students win ON win.id = m.winner_id
          ORDER BY r.number, m.board_no
        `)
      ).rows;

      const header = 'round,round_label,match_code,white,white_reg,white_sec,black,black_reg,black_sec,status,result,winner\n';
      const body = rows
        .map((x) =>
          [
            x.round,
            x.round_label,
            x.match_code,
            x.white_name,
            x.white_reg,
            x.white_sec,
            x.black_name || 'BYE',
            x.black_reg || '',
            x.black_sec || '',
            x.status,
            x.proposed_result || '',
            x.winner_name || '',
          ]
            .map(csvFormulaSafe)
            .join(',')
        )
        .join('\n');

      res.setHeader('Content-Disposition', 'attachment; filename="mca-chess-results.csv"');
      res.type('text/csv').send(header + body);
    })
  );

  app.get(
    '/api/admin/export.pdf',
    adminOnly,
    wrap(async (req, res) => {
      const tournament = await q1(
        { query },
        `SELECT t.*,
          ch.name AS champion_name, ch.reg_no AS champion_reg, chs.code AS champion_section,
          ru.name AS runner_up_name, ru.reg_no AS runner_up_reg, rus.code AS runner_up_section
         FROM tournaments t
         LEFT JOIN students ch ON ch.id = t.champion_id
         LEFT JOIN sections chs ON chs.id = ch.section_id
         LEFT JOIN students ru ON ru.id = t.runner_up_id
         LEFT JOIN sections rus ON rus.id = ru.section_id
         WHERE t.id = 1`
      );
      const matches = (
        await query(`
          SELECT r.label AS round_label, m.match_code AS code, m.is_bye, m.status, m.proposed_result,
                 w.name AS wn, wx.code AS ws, b.name AS bn, bx.code AS bs, win.name AS winner_name
          FROM matches m
          JOIN rounds r ON r.id = m.round_id
          JOIN students w ON w.id = m.white_id
          JOIN sections wx ON wx.id = w.section_id
          LEFT JOIN students b ON b.id = m.black_id
          LEFT JOIN sections bx ON bx.id = b.section_id
          LEFT JOIN students win ON win.id = m.winner_id
          ORDER BY r.number, m.board_no
        `)
      ).rows;
      const { team, boards } = await getTeamPayload(false);
      const pdfBuffer = await buildTournamentPdfBuffer({
        tournament,
        matches,
        team,
        teamBoards: boards,
      });

      res.setHeader('Content-Disposition', 'attachment; filename="mca-chess-report.pdf"');
      res.type('application/pdf').send(pdfBuffer);
    })
  );

  // SPA fallback for client routes
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    const indexPath = path.join(publicDir, 'index.html');
    if (fs.existsSync(indexPath)) return res.sendFile(indexPath);
    res.status(404).send('Frontend build not found');
  });

  return { app, activateCountdownIfDue, emitLiveUpdate };
}

async function initializeDatabase() {
  const dbMode = await initDb();
  const existingUser = await q1({ query }, 'SELECT 1 AS x FROM admin_users');
  if (!existingUser) {
    const adminUser = process.env.ADMIN_USER || 'admin';
    const adminPass = process.env.ADMIN_PASS;
    if (!adminPass || adminPass.length < 12) {
      throw new Error('Set ADMIN_PASS to a password of at least 12 characters before first startup');
    }
    await query(
      "INSERT INTO admin_users(username, pass_hash, role, full_name) VALUES ($1, $2, 'admin', 'Chief Tournament Arbiter')",
      [adminUser, bcrypt.hashSync(adminPass, 10)]
    );
    console.log(`[MCA Chess] Seeded default admin account: username="${adminUser}"`);
  }
  return dbMode;
}

async function startServer() {
  const dbMode = await initializeDatabase();
  const port = Number(process.env.PORT || 3000);
  const { app, activateCountdownIfDue, emitLiveUpdate } = createApp();

  // Efficient server-authoritative clock timeout & countdown sweep (skips tx when idle)
  const sweepTimer = setInterval(async () => {
    try {
      await activateCountdownIfDue();

      const hasLive = await q1(
        { query },
        "SELECT 1 AS x WHERE EXISTS(SELECT 1 FROM matches WHERE status='live') OR EXISTS(SELECT 1 FROM team_matches WHERE status='live')"
      );
      if (!hasLive) return;

      let flagged = false;
      await tx(async (c) => {
        const liveMatches = (
          await c.query("SELECT * FROM matches WHERE status = 'live' FOR UPDATE")
        ).rows;
        for (const m of liveMatches) {
          const ck = clockKeyForSan(m.san);
          const elapsed = m.last_ts ? Date.now() - new Date(m.last_ts).getTime() : 0;
          if (m[ck] - elapsed <= 0) {
            const side = (Array.isArray(m.san) ? m.san.length : 0) % 2 === 1 ? 'b' : 'w';
            await c.query(`UPDATE matches SET ${ck} = 0 WHERE id = $1`, [m.id]);
            await c.query(
              "UPDATE matches SET status = 'awaiting', proposed_result = $2, reason = 'timeout' WHERE id = $1",
              [m.id, side === 'w' ? '0-1' : '1-0']
            );
            flagged = true;
          }
        }

        const liveTeam = (
          await c.query("SELECT * FROM team_matches WHERE status = 'live' FOR UPDATE")
        ).rows;
        for (const tm of liveTeam) {
          const ck = clockKeyForSan(tm.san);
          const elapsed = tm.last_ts ? Date.now() - new Date(tm.last_ts).getTime() : 0;
          if (tm[ck] - elapsed <= 0) {
            const side = (Array.isArray(tm.san) ? tm.san.length : 0) % 2 === 1 ? 'b' : 'w';
            await c.query(`UPDATE team_matches SET ${ck} = 0 WHERE id = $1`, [tm.id]);
            await c.query(
              "UPDATE team_matches SET status = 'awaiting', proposed_result = $2, reason = 'timeout' WHERE id = $1",
              [tm.id, side === 'w' ? '0-1' : '1-0']
            );
            flagged = true;
          }
        }
      });

      if (flagged) emitLiveUpdate('timeout');
    } catch {
      // swallow transient sweep error
    }
  }, 1000);
  sweepTimer.unref();

  const server = app.listen(port, () => {
    console.log(`[MCA Chess] Server running on http://localhost:${port} (DB: ${dbMode})`);
  });
  return { app, server, activateCountdownIfDue };
}

if (require.main === module) {
  startServer().catch((e) => {
    console.error('Failed to start server:', e);
    process.exit(1);
  });
}

module.exports = { createApp, initializeDatabase, startServer };
