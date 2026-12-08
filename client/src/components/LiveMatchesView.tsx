import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, Radio, Swords, CalendarClock, Tv, UserCheck, Ban } from 'lucide-react';
import { api } from '../api';
import type { MatchSummary, TournamentStats } from '../types';

interface PlayerStatusResult {
  student: {
    id: number;
    name: string;
    reg_no: string;
    section: 'A' | 'B';
    verified: boolean;
    participant_status: string | null;
    eliminated_round: number | null;
  };
  isEliminated: boolean;
  rematchAllowed: boolean;
  mode: 'spectator_only' | 'assigned_match' | 'champion' | 'waiting_lobby';
  currentMatch: {
    id: number;
    code: string;
    status: string;
    is_bye: boolean;
    round_label: string;
    wn: string;
    ws: string;
    bn: string | null;
    bs: string | null;
  } | null;
}

export const LiveMatchesView: React.FC<{
  stats: TournamentStats | null;
  refreshSignal: number;
  onSelectMatch: (matchId: number, spectatorOnly?: boolean) => void;
}> = ({ stats, refreshSignal, onSelectMatch }) => {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [filter, setFilter] = useState<'active' | 'all'>('active');
  const [nameInput, setNameInput] = useState(() => sessionStorage.getItem('mca_player_name') || '');
  const [regInput, setRegInput] = useState(() => sessionStorage.getItem('mca_my_reg') || '');
  const [playerStatus, setPlayerStatus] = useState<PlayerStatusResult | null>(null);
  const [lookupError, setLookupError] = useState('');

  useEffect(() => {
    api<{ matches: MatchSummary[] }>('/bracket')
      .then((res) => setMatches(res.matches))
      .catch(() => {});
  }, [refreshSignal]);

  async function checkPlayerStatus(nameValue: string, regNoValue: string) {
    const cleanName = nameValue.trim();
    const clean = regNoValue.trim().toUpperCase();
    if (!cleanName || !clean) {
      setLookupError('Enter both player name and register number');
      return;
    }
    sessionStorage.setItem('mca_player_name', cleanName);
    sessionStorage.setItem('mca_my_reg', clean);
    setLookupError('');
    try {
      const res = await api<PlayerStatusResult>('/player/login', {
        method: 'POST',
        body: { name: cleanName, reg_no: clean },
      });
      setPlayerStatus(res);
    } catch (e) {
      setPlayerStatus(null);
      setLookupError(e instanceof Error ? e.message : 'Register number not found');
    }
  }

  useEffect(() => {
    if (nameInput && regInput) checkPlayerStatus(nameInput, regInput);
  }, [refreshSignal]);

  const displayed = matches.filter((m) => {
    if (m.is_bye) return false;
    if (filter === 'active') return ['live', 'awaiting', 'scheduled'].includes(m.status);
    return true;
  });

  const isEliminatedSpectator = Boolean(playerStatus?.isEliminated);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5">
      {/* Live Broadcast Header */}
      <div className="rounded-2xl bg-panel gold-border p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-gold-300 flex items-center gap-2">
            <Tv className="w-5 h-5 text-red-400 animate-pulse" aria-hidden="true" />
            Live 3D Chess Broadcast &amp; Spectator Arena
          </h2>
          <p className="text-xs text-slate-300">
            All students &amp; eliminated players can watch active matches live in 3D without logging in. Eliminated players cannot play a rematch.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/15 border border-red-500/40 text-red-200 text-xs font-semibold">
            <Radio className="w-3.5 h-3.5 animate-pulse" />
            {stats?.live_matches ?? 0} Live · {stats?.spectators_online ?? 1} Watching
          </span>
          <button
            type="button"
            onClick={() => setFilter('active')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
              filter === 'active'
                ? 'bg-gold-500 text-black border-gold-400'
                : 'border-gold-500/30 text-slate-300'
            }`}
          >
            Live &amp; Upcoming
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
              filter === 'all'
                ? 'bg-gold-500 text-black border-gold-400'
                : 'border-gold-500/30 text-slate-300'
            }`}
          >
            All Matches ({matches.filter((m) => !m.is_bye).length})
          </button>
        </div>
      </div>

      {/* Player Status & Rematch Gate Lookup */}
      <div className="rounded-2xl bg-panel gold-border p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-bold text-gold-300 flex items-center gap-1.5">
              <UserCheck className="w-4 h-4" /> My Player / Spectator Check
            </h3>
            <p className="text-xs text-slate-300">
              Login with the exact name and Register Number used during one-time registration to view your match or spectator status.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              checkPlayerStatus(nameInput, regInput);
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              aria-label="Enter your full name"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Full Name"
              className="px-3 py-1.5 rounded-lg bg-black border border-gold-500/40 text-xs text-white"
            />
            <input
              aria-label="Enter your register number"
              value={regInput}
              onChange={(e) => setRegInput(e.target.value.toUpperCase())}
              placeholder="Register No (e.g. MCA26A01)"
              className="px-3 py-1.5 rounded-lg bg-black border border-gold-500/40 text-xs font-mono text-white"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-gold-500 text-black font-bold text-xs hover:bg-gold-400"
            >
              Check Status
            </button>
          </form>
        </div>

        {lookupError && <p className="text-xs text-rose-300">{lookupError}</p>}

        {playerStatus && (
          <div
            role="status"
            className={`rounded-xl p-3 border text-xs flex flex-wrap items-center justify-between gap-3 ${
              playerStatus.isEliminated
                ? 'bg-rose-950/35 border-rose-500/50 text-rose-100'
                : playerStatus.mode === 'assigned_match'
                ? 'bg-emerald-950/35 border-emerald-500/50 text-emerald-100'
                : 'bg-black/50 border-gold-500/35 text-slate-200'
            }`}
          >
            <div>
              <strong className="text-white">
                {playerStatus.student.name} ({playerStatus.student.reg_no} · Sec {playerStatus.student.section}):
              </strong>{' '}
              {playerStatus.isEliminated ? (
                <span className="inline-flex items-center gap-1 text-rose-200 font-semibold">
                  <Ban className="w-3.5 h-3.5" />
                  OUT in Round {playerStatus.student.eliminated_round || 1} — Rematches are not permitted. Watching Live Matches in Spectator Mode only.
                </span>
              ) : playerStatus.mode === 'champion' ? (
                <span className="text-gold-300 font-bold">🏆 Tournament Champion!</span>
              ) : playerStatus.currentMatch ? (
                <span>
                  Assigned to <strong>{playerStatus.currentMatch.code}</strong> ({playerStatus.currentMatch.round_label}) —{' '}
                  {playerStatus.currentMatch.wn} vs {playerStatus.currentMatch.bn || 'BYE'} [{playerStatus.currentMatch.status.toUpperCase()}]
                </span>
              ) : (
                <span>Waiting in Section {playerStatus.student.section} Lobby for shuffle &amp; match start.</span>
              )}
            </div>

            {!playerStatus.isEliminated && playerStatus.currentMatch && !playerStatus.currentMatch.is_bye && (
              <button
                type="button"
                onClick={() => onSelectMatch(playerStatus.currentMatch!.id, false)}
                className="px-3 py-1.5 rounded-lg bg-emerald-500 text-black font-bold text-xs hover:bg-emerald-400"
              >
                Open My 3D Match Board
              </button>
            )}
          </div>
        )}
      </div>

      {displayed.length === 0 ? (
        <div className="rounded-2xl bg-panel gold-border p-12 text-center text-slate-300 text-sm">
          No matches available in this view yet. Registered players are waiting in the Section A &amp; B lobby for the draw.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {displayed.map((m) => (
            <motion.div
              key={m.id}
              whileHover={{ y: -2 }}
              onClick={() => onSelectMatch(m.id, isEliminatedSpectator)}
              className={`rounded-2xl bg-[#0b0c12] border p-4 cursor-pointer transition space-y-3 ${
                m.status === 'live'
                  ? 'border-red-500/60 shadow-[0_0_20px_rgba(239,68,68,0.18)]'
                  : 'border-gold-500/35 hover:border-gold-400'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-bold text-gold-300">
                  {m.code} · {m.round_label}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                    m.status === 'live'
                      ? 'bg-red-500/20 text-red-200 animate-pulse'
                      : m.status === 'awaiting'
                      ? 'bg-amber-500/20 text-amber-200'
                      : m.status === 'confirmed'
                      ? 'bg-emerald-500/20 text-emerald-200'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {m.status === 'live' ? '● LIVE STREAM' : m.status}
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between bg-black/50 px-3 py-2 rounded-lg">
                  <div className="truncate pr-2">
                    <span className="text-sm font-semibold text-white">⬜ {m.wn}</span>
                    <span className="block text-[11px] text-slate-400 font-mono">{m.wr}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                      m.ws === 'A' ? 'bg-silver-400 text-black' : 'bg-gold-500 text-black'
                    }`}
                  >
                    Sec {m.ws}
                  </span>
                </div>

                <div className="flex items-center justify-between bg-black/50 px-3 py-2 rounded-lg">
                  <div className="truncate pr-2">
                    <span className="text-sm font-semibold text-silver-200">⬛ {m.bn}</span>
                    <span className="block text-[11px] text-slate-400 font-mono">{m.br}</span>
                  </div>
                  {m.bs && (
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        m.bs === 'A' ? 'bg-silver-400 text-black' : 'bg-gold-500 text-black'
                      }`}
                    >
                      Sec {m.bs}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-300 pt-1 border-t border-white/5">
                <span className="flex items-center gap-1">
                  {m.scheduled_at ? (
                    <>
                      <CalendarClock className="w-3.5 h-3.5 text-gold-400" />
                      {new Date(m.scheduled_at).toLocaleString()}
                    </>
                  ) : (
                    <>Referee: {m.referee_name || 'Unassigned'}</>
                  )}
                </span>
                <span className="inline-flex items-center gap-1 text-gold-300 font-semibold">
                  {m.status === 'live' || isEliminatedSpectator ? (
                    <>
                      <Eye className="w-3.5 h-3.5" /> Watch Live 3D
                    </>
                  ) : (
                    <>
                      <Swords className="w-3.5 h-3.5" /> Open 3D Board
                    </>
                  )}
                </span>
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </motion.div>
  );
};
