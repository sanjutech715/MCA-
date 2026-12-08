export type SectionCode = 'A' | 'B';
export type UserRole = 'admin' | 'referee';

export interface AuthUser {
  id: number;
  username: string;
  role: UserRole;
  fullName: string;
  refereeId: number | null;
}

export interface TournamentStats {
  total: number;
  a_count: number;
  b_count: number;
  eligible: number;
  eliminated: number;
  qualified: number;
  live_matches: number;
  current_round: number;
  name: string;
  reg_status: 'open' | 'closed';
  draw_locked: boolean;
  status: 'setup' | 'drawn' | 'running' | 'complete';
  champion_id: number | null;
  runner_up_id: number | null;
  participant_cap: number;
  time_ms: number;
  spectators_online?: number;
  countdown_target_at: string | null;
  countdown_scope: string | null;
  countdown_started_by: string | null;
  server_now: number;
  team_status?: 'setup' | 'locked' | 'live' | 'tiebreak' | 'complete';
  team_winner_section?: SectionCode | null;
  team_a_score?: string | number;
  team_b_score?: string | number;
  team_tiebreak_note?: string | null;
}

export interface Student {
  id: number;
  name: string;
  reg_no: string;
  section: SectionCode;
  department: string;
  photo_url: string | null;
  verified: boolean;
  fair_play_accepted: boolean;
  created_at: string;
  participant_status: 'active' | 'eliminated' | 'qualified' | null;
  bye_used: boolean | null;
  eliminated_round: number | null;
}

export interface RoundInfo {
  id: number;
  number: number;
  label: string;
  seed: string;
  created_at: string;
}

export interface MatchSummary {
  id: number;
  code: string;
  round: number;
  round_label: string;
  round_seed: string;
  board_no: number;
  is_bye: boolean;
  status: 'scheduled' | 'live' | 'awaiting' | 'confirmed' | 'disputed';
  stage: number;
  winner_id: number | null;
  proposed_result: '1-0' | '0-1' | '1/2-1/2' | null;
  reason: string | null;
  referee_id: number | null;
  referee_name: string | null;
  scheduled_at: string | null;
  white_id: number;
  black_id: number | null;
  wn: string;
  wr: string;
  ws: SectionCode;
  wphoto: string | null;
  bn: string | null;
  br: string | null;
  bs: SectionCode | null;
  bphoto: string | null;
  white_code?: string;
  black_code?: string;
  white_ms?: number;
  black_ms?: number;
}

export interface MatchDetail extends MatchSummary {
  san: string[];
  fen: string;
  white_ms: number;
  black_ms: number;
  last_ts: string | null;
  now: number;
  pgn: string;
  turn: 'w' | 'b';
  inCheck: boolean;
  canClaimDraw?: boolean;
  history: Array<{
    id: number;
    stage: number;
    result: string;
    reported_by: string;
    reason: string | null;
    pgn: string;
    created_at: string;
  }>;
  reports: Array<{
    id: number;
    category: string;
    status: string;
    created_at: string;
  }>;
}

export interface LeaderboardEntry {
  id: number;
  name: string;
  reg_no: string;
  section: SectionCode;
  photo_url: string | null;
  participant_status: string | null;
  eliminated_round: number | null;
  wins: number;
  byes: number;
  maxRound: number;
  matches: Array<{
    code: string;
    round: string;
    opponent: string;
    result: 'WIN' | 'LOSS' | 'BYE';
    matchId?: number;
  }>;
}

export interface LeaderboardResponse {
  tournament: TournamentStats;
  champion: LeaderboardEntry | null;
  runnerUp: LeaderboardEntry | null;
  thirdPlace: LeaderboardEntry | null;
  semiFinalists: LeaderboardEntry[];
  standings: LeaderboardEntry[];
}

export interface TeamChampionshipInfo {
  id: number;
  name: string;
  team_size: number;
  status: 'setup' | 'locked' | 'live' | 'tiebreak' | 'complete';
  a_score: string | number;
  b_score: string | number;
  winner_section: SectionCode | null;
  tiebreak_note: string | null;
}

export interface TeamBoard {
  id: number;
  board_no: number;
  is_tiebreak: boolean;
  match_code: string;
  white_section: SectionCode;
  referee_id: number | null;
  referee_name: string | null;
  status: 'scheduled' | 'live' | 'awaiting' | 'confirmed';
  san: string[];
  fen: string;
  white_ms: number;
  black_ms: number;
  last_ts: string | null;
  proposed_result: '1-0' | '0-1' | '1/2-1/2' | null;
  result: '1-0' | '0-1' | '1/2-1/2' | null;
  reason: string | null;
  a_student_id: number;
  a_name: string;
  a_reg: string;
  a_photo: string | null;
  b_student_id: number;
  b_name: string;
  b_reg: string;
  b_photo: string | null;
  white_code?: string;
  black_code?: string;
}

export interface TeamResponse {
  team: TeamChampionshipInfo;
  players: Array<{
    board_no: number;
    section: SectionCode;
    student_id: number;
    result: string | number | null;
    name: string;
    reg_no: string;
    photo_url: string | null;
  }>;
  boards: TeamBoard[];
}

export interface RefereeInfo {
  id: number;
  user_id: number;
  full_name: string;
  department: string;
  active: boolean;
  username: string;
}

export interface FairPlayReport {
  id: number;
  match_id: number | null;
  match_code: string | null;
  reporter: string;
  reporter_role: string;
  category: string;
  details: string;
  appeal_text: string | null;
  status: 'open' | 'investigating' | 'resolved' | 'dismissed';
  resolution: string | null;
  resolved_by: string | null;
  created_at: string;
  match_status?: string;
}

export interface AuditLogEntry {
  id: number;
  actor: string;
  actor_role: string;
  action: string;
  details: Record<string, unknown>;
  prev_hash: string;
  hash: string;
  created_at: string;
}
