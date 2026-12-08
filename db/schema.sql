-- MCA Grand Chess Championship 2026 - PostgreSQL Schema

CREATE TABLE IF NOT EXISTS sections (
  id SERIAL PRIMARY KEY,
  code CHAR(1) UNIQUE NOT NULL CHECK (code IN ('A', 'B')),
  name TEXT NOT NULL
);

INSERT INTO sections (code, name)
VALUES ('A', 'Section A'), ('B', 'Section B')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS students (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  reg_no TEXT UNIQUE NOT NULL,
  section_id INT NOT NULL REFERENCES sections(id),
  department TEXT NOT NULL DEFAULT 'MCA',
  photo_url TEXT,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  fair_play_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tournaments (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name TEXT NOT NULL DEFAULT 'MCA Grand Chess Championship 2026',
  reg_status TEXT NOT NULL DEFAULT 'open' CHECK (reg_status IN ('open', 'closed')),
  draw_locked BOOLEAN NOT NULL DEFAULT FALSE,
  time_ms INT NOT NULL DEFAULT 600000 CHECK (time_ms >= 60000),
  participant_cap INT NOT NULL DEFAULT 125 CHECK (participant_cap >= 2),
  status TEXT NOT NULL DEFAULT 'setup' CHECK (status IN ('setup', 'drawn', 'running', 'complete')),
  champion_id INT REFERENCES students(id),
  runner_up_id INT REFERENCES students(id),
  countdown_target_at TIMESTAMPTZ,
  countdown_scope TEXT,
  countdown_started_by TEXT
);

INSERT INTO tournaments (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Ensure countdown columns exist on existing databases
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS countdown_target_at TIMESTAMPTZ;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS countdown_scope TEXT;
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS countdown_started_by TEXT;

CREATE TABLE IF NOT EXISTS admin_users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  pass_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'referee')),
  full_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS referees (
  id SERIAL PRIMARY KEY,
  user_id INT UNIQUE NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT 'MCA',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS participants (
  tournament_id INT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  student_id INT UNIQUE NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'eliminated', 'qualified')),
  bye_used BOOLEAN NOT NULL DEFAULT FALSE,
  eliminated_round INT,
  PRIMARY KEY (tournament_id, student_id)
);

CREATE TABLE IF NOT EXISTS rounds (
  id SERIAL PRIMARY KEY,
  tournament_id INT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  number INT NOT NULL,
  label TEXT NOT NULL,
  seed TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_id, number)
);

CREATE TABLE IF NOT EXISTS matches (
  id SERIAL PRIMARY KEY,
  round_id INT NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  match_code TEXT UNIQUE NOT NULL,
  board_no INT NOT NULL,
  white_id INT NOT NULL REFERENCES students(id),
  black_id INT REFERENCES students(id),
  referee_id INT REFERENCES referees(id),
  is_bye BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'awaiting', 'confirmed', 'disputed')),
  stage INT NOT NULL DEFAULT 0,
  san JSONB NOT NULL DEFAULT '[]'::jsonb,
  fen TEXT NOT NULL,
  white_ms INT NOT NULL,
  black_ms INT NOT NULL,
  last_ts TIMESTAMPTZ,
  white_code TEXT NOT NULL,
  black_code TEXT NOT NULL,
  proposed_result TEXT CHECK (proposed_result IN ('1-0', '0-1', '1/2-1/2') OR proposed_result IS NULL),
  reason TEXT,
  winner_id INT REFERENCES students(id),
  scheduled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (round_id, white_id),
  UNIQUE (round_id, black_id),
  CHECK (white_id IS DISTINCT FROM black_id)
);

CREATE TABLE IF NOT EXISTS match_results (
  id SERIAL PRIMARY KEY,
  match_id INT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  stage INT NOT NULL DEFAULT 0,
  result TEXT NOT NULL CHECK (result IN ('1-0', '0-1', '1/2-1/2')),
  reported_by TEXT NOT NULL,
  reason TEXT,
  pgn TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fair_play_reports (
  id SERIAL PRIMARY KEY,
  match_id INT REFERENCES matches(id) ON DELETE CASCADE,
  match_code TEXT,
  reporter TEXT NOT NULL,
  reporter_role TEXT NOT NULL DEFAULT 'referee',
  category TEXT NOT NULL DEFAULT 'suspicious_activity' CHECK (category IN ('suspicious_activity', 'device_violation', 'external_assistance', 'dispute_appeal', 'other')),
  details TEXT NOT NULL,
  appeal_text TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved', 'dismissed')),
  resolution TEXT,
  resolved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS team_championship (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name TEXT NOT NULL DEFAULT 'A Section vs B Section Team Championship',
  team_size INT NOT NULL DEFAULT 10 CHECK (team_size >= 1 AND team_size <= 30),
  status TEXT NOT NULL DEFAULT 'setup' CHECK (status IN ('setup', 'locked', 'live', 'tiebreak', 'complete')),
  a_score NUMERIC(5,1) NOT NULL DEFAULT 0,
  b_score NUMERIC(5,1) NOT NULL DEFAULT 0,
  winner_section CHAR(1) CHECK (winner_section IN ('A', 'B') OR winner_section IS NULL),
  tiebreak_note TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO team_championship (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS team_players (
  team_id INT NOT NULL REFERENCES team_championship(id) ON DELETE CASCADE,
  board_no INT NOT NULL,
  section_id INT NOT NULL REFERENCES sections(id),
  student_id INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  result NUMERIC(2,1) CHECK (result IN (0, 0.5, 1) OR result IS NULL),
  PRIMARY KEY (team_id, board_no, section_id),
  UNIQUE (team_id, student_id)
);

CREATE TABLE IF NOT EXISTS team_matches (
  id SERIAL PRIMARY KEY,
  team_id INT NOT NULL REFERENCES team_championship(id) ON DELETE CASCADE,
  board_no INT NOT NULL,
  is_tiebreak BOOLEAN NOT NULL DEFAULT FALSE,
  match_code TEXT UNIQUE NOT NULL,
  a_student_id INT NOT NULL REFERENCES students(id),
  b_student_id INT NOT NULL REFERENCES students(id),
  white_section CHAR(1) NOT NULL DEFAULT 'A' CHECK (white_section IN ('A', 'B')),
  referee_id INT REFERENCES referees(id),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'awaiting', 'confirmed')),
  san JSONB NOT NULL DEFAULT '[]'::jsonb,
  fen TEXT NOT NULL,
  white_ms INT NOT NULL DEFAULT 600000,
  black_ms INT NOT NULL DEFAULT 600000,
  last_ts TIMESTAMPTZ,
  white_code TEXT NOT NULL,
  black_code TEXT NOT NULL,
  proposed_result TEXT CHECK (proposed_result IN ('1-0', '0-1', '1/2-1/2') OR proposed_result IS NULL),
  result TEXT CHECK (result IN ('1-0', '0-1', '1/2-1/2') OR result IS NULL),
  reason TEXT,
  UNIQUE (team_id, board_no, is_tiebreak)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor TEXT NOT NULL,
  actor_role TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION no_mutate() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_immutable ON audit_logs;
CREATE TRIGGER audit_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION no_mutate();

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_students_section ON students(section_id);
CREATE INDEX IF NOT EXISTS idx_participants_status ON participants(status);
CREATE INDEX IF NOT EXISTS idx_matches_round_board ON matches(round_id, board_no);
CREATE INDEX IF NOT EXISTS idx_matches_status ON matches(status);
CREATE INDEX IF NOT EXISTS idx_matches_referee ON matches(referee_id);
CREATE INDEX IF NOT EXISTS idx_team_matches_status ON team_matches(team_id, status);
CREATE INDEX IF NOT EXISTS idx_fair_play_match ON fair_play_reports(match_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
