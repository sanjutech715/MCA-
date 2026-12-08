import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Shield, Swords, Trophy, Users, Play, CheckCircle2, Sparkles } from 'lucide-react';
import { api } from '../api';
import type { AuthUser, RefereeInfo, Student, TeamResponse } from '../types';

export const TeamChampionshipView: React.FC<{
  refreshSignal: number;
  user: AuthUser | null;
  onSelectTeamMatch: (matchId: number) => void;
  onCelebrateTeam?: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ refreshSignal, user, onSelectTeamMatch, onCelebrateTeam, onToast }) => {
  const [data, setData] = useState<TeamResponse | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [referees, setReferees] = useState<RefereeInfo[]>([]);
  const [teamSizeInput, setTeamSizeInput] = useState(10);
  const [selectedA, setSelectedA] = useState<number[]>([]);
  const [selectedB, setSelectedB] = useState<number[]>([]);
  const [reasonByBoard, setReasonByBoard] = useState<Record<number, string>>({});

  async function loadTeam() {
    try {
      const endpoint = user ? '/team/admin' : '/team';
      const res = await api<TeamResponse>(endpoint);
      setData(res);
      setTeamSizeInput(res.team.team_size);
      const aExisting = res.players
        .filter((p) => p.section === 'A')
        .sort((x, y) => x.board_no - y.board_no)
        .map((p) => p.student_id);
      const bExisting = res.players
        .filter((p) => p.section === 'B')
        .sort((x, y) => x.board_no - y.board_no)
        .map((p) => p.student_id);
      setSelectedA((prev) =>
        aExisting.length === res.team.team_size
          ? aExisting
          : prev.length === res.team.team_size
          ? prev
          : Array(res.team.team_size).fill(0)
      );
      setSelectedB((prev) =>
        bExisting.length === res.team.team_size
          ? bExisting
          : prev.length === res.team.team_size
          ? prev
          : Array(res.team.team_size).fill(0)
      );
    } catch {
      // fallback to public endpoint if auth expired
    }
  }

  useEffect(() => {
    loadTeam();
    api<Student[]>('/students').then(setStudents).catch(() => {});
    if (user?.role === 'admin') {
      api<RefereeInfo[]>('/admin/referees').then(setReferees).catch(() => {});
    }
  }, [refreshSignal, user?.id]);

  if (!data) {
    return (
      <div className="rounded-2xl bg-panel gold-border p-10 text-center text-silver-400">
        Loading Team Championship...
      </div>
    );
  }

  const aStudents = students.filter((s) => s.section === 'A');
  const bStudents = students.filter((s) => s.section === 'B');
  const aScore = Number(data.team.a_score || 0);
  const bScore = Number(data.team.b_score || 0);

  async function updateTeamSize() {
    try {
      await api('/admin/team/config', {
        method: 'POST',
        body: { team_size: teamSizeInput },
      });
      onToast(`Team Championship size updated to ${teamSizeInput} boards`);
      await loadTeam();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Failed to update team size', true);
    }
  }

  function autoFillLineup() {
    const size = data!.team.team_size;
    setSelectedA(aStudents.slice(0, size).map((s) => s.id));
    setSelectedB(bStudents.slice(0, size).map((s) => s.id));
  }

  async function confirmLineup() {
    if (selectedA.some((id) => !id) || selectedB.some((id) => !id)) {
      onToast(`Select all ${data!.team.team_size} players for both Section A and Section B`, true);
      return;
    }
    try {
      await api('/admin/team/lineup', {
        method: 'POST',
        body: { a_ids: selectedA, b_ids: selectedB },
      });
      onToast('Team Championship lineup confirmed & boards generated!');
      await loadTeam();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Failed to confirm lineup', true);
    }
  }

  async function assignTeamReferee(boardId: number, refId: number) {
    try {
      await api(`/admin/team/matches/${boardId}/referee`, {
        method: 'POST',
        body: { referee_id: refId },
      });
      onToast('Referee assigned to team board');
      await loadTeam();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Failed to assign referee', true);
    }
  }

  async function startTeamBoard(boardId: number) {
    try {
      await api(`/team/matches/${boardId}/start`, { method: 'POST' });
      onToast('Team board started!');
      await loadTeam();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Failed to start team board', true);
    }
  }

  async function confirmTeamResult(boardId: number, result: '1-0' | '0-1' | '1/2-1/2') {
    try {
      await api(`/team/matches/${boardId}/confirm`, {
        method: 'POST',
        body: { result, reason: reasonByBoard[boardId] || '' },
      });
      onToast(`Board result ${result} confirmed`);
      await loadTeam();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Failed to confirm board result', true);
    }
  }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      {/* Scoreboard Banner */}
      <div className="rounded-2xl bg-gradient-to-br from-[#0f111a] via-[#090a0f] to-[#12100a] gold-border-strong p-6">
        <div className="text-center space-y-1 mb-5">
          <span className="text-xs uppercase tracking-[0.22em] text-gold-300">
            Department Team Battle · {data.team.team_size} Boards · Win = 1 · Draw = 0.5 · Loss = 0
          </span>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            A Section vs B Section Team Championship
          </h2>
        </div>

        <div className="grid grid-cols-3 items-center gap-4 max-w-2xl mx-auto">
          <div className="rounded-xl bg-black/60 border border-silver-400/40 p-4 text-center">
            <div className="text-xs font-bold uppercase tracking-wider text-silver-300">Section A</div>
            <div className="text-4xl font-display font-extrabold text-white mt-1">{aScore}</div>
          </div>
          <div className="text-center space-y-1">
            <Swords className="w-7 h-7 text-gold-400 mx-auto" />
            <div className="text-xs uppercase font-bold tracking-widest text-gold-300">
              {data.team.status}
            </div>
            {data.team.winner_section && (
              <div className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-gold-500 text-black text-xs font-bold">
                <Trophy className="w-3.5 h-3.5" /> Section {data.team.winner_section} Wins!
              </div>
            )}
          </div>
          <div className="rounded-xl bg-black/60 border border-gold-500/40 p-4 text-center">
            <div className="text-xs font-bold uppercase tracking-wider text-gold-300">Section B</div>
            <div className="text-4xl font-display font-extrabold text-gold-300 mt-1">{bScore}</div>
          </div>
        </div>

        {data.team.tiebreak_note && (
          <p className="text-center text-xs text-amber-300 mt-4">{data.team.tiebreak_note}</p>
        )}

        {data.team.status === 'complete' && data.team.winner_section && onCelebrateTeam && (
          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={onCelebrateTeam}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gold-500/20 border border-gold-400 text-gold-300 text-xs font-bold hover:bg-gold-500 hover:text-black transition"
            >
              <Sparkles className="w-4 h-4" /> View Team Champion Celebration
            </button>
          </div>
        )}
      </div>

      {/* Team Leaderboard Summary */}
      <div className="rounded-2xl bg-panel gold-border overflow-hidden">
        <div className="px-5 py-3 border-b border-white/10 flex items-center justify-between">
          <h3 className="font-display text-sm font-bold text-gold-300">Team Leaderboard</h3>
          <span className="text-xs text-slate-400">Standings by Match Points</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-black/60 text-gold-300 uppercase">
              <tr>
                <th className="px-4 py-2.5">Rank</th>
                <th className="px-4 py-2.5">Team</th>
                <th className="px-4 py-2.5">Board Wins</th>
                <th className="px-4 py-2.5">Draws</th>
                <th className="px-4 py-2.5">Losses</th>
                <th className="px-4 py-2.5">Total Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {[
                { sec: 'A' as const, score: aScore },
                { sec: 'B' as const, score: bScore },
              ]
                .sort((x, y) => {
                  if (data.team.winner_section === x.sec) return -1;
                  if (data.team.winner_section === y.sec) return 1;
                  return y.score - x.score;
                })
                .map((row, idx) => {
                  const secPlayers = data.players.filter((p) => p.section === row.sec && p.result !== null);
                  const wins = secPlayers.filter((p) => Number(p.result) === 1).length;
                  const draws = secPlayers.filter((p) => Number(p.result) === 0.5).length;
                  const losses = secPlayers.filter((p) => Number(p.result) === 0).length;
                  return (
                    <tr key={row.sec} className={data.team.winner_section === row.sec ? 'bg-gold-500/10' : ''}>
                      <td className="px-4 py-2.5 font-mono font-bold text-gold-300">#{idx + 1}</td>
                      <td className="px-4 py-2.5 font-semibold text-white">
                        Section {row.sec} {data.team.winner_section === row.sec ? '🏆' : ''}
                      </td>
                      <td className="px-4 py-2.5 text-emerald-300">{wins}</td>
                      <td className="px-4 py-2.5 text-amber-300">{draws}</td>
                      <td className="px-4 py-2.5 text-rose-300">{losses}</td>
                      <td className="px-4 py-2.5 font-mono font-bold text-gold-300">{row.score}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Admin Team Lineup Configuration */}
      {user?.role === 'admin' && ['setup', 'locked'].includes(data.team.status) && (
        <div className="rounded-2xl bg-panel gold-border p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-gold-300 font-display font-bold">
              <Users className="w-5 h-5" />
              Admin Team Lineup &amp; Board Configuration
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-silver-400">Team Size:</label>
              <input
                type="number"
                min={1}
                max={30}
                value={teamSizeInput}
                onChange={(e) => setTeamSizeInput(Number(e.target.value))}
                className="w-20 px-2 py-1.5 rounded-lg bg-black border border-gold-500/40 text-xs text-white"
              />
              <button
                onClick={updateTeamSize}
                className="px-3 py-1.5 rounded-lg border border-gold-500/50 text-gold-300 text-xs hover:bg-gold-500/15"
              >
                Save Size
              </button>
              <button
                onClick={autoFillLineup}
                className="px-3 py-1.5 rounded-lg border border-white/20 text-silver-300 text-xs hover:bg-white/10"
              >
                Auto-Fill Available
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {Array.from({ length: data.team.team_size }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-xl bg-black/50 border border-white/10 p-3 grid grid-cols-1 sm:grid-cols-2 gap-2"
              >
                <div>
                  <label className="block text-[11px] text-silver-400 mb-1">Board {idx + 1} · A{idx + 1}</label>
                  <select
                    value={selectedA[idx] || 0}
                    onChange={(e) => {
                      const next = [...selectedA];
                      next[idx] = Number(e.target.value);
                      setSelectedA(next);
                    }}
                    className="w-full px-2 py-1.5 rounded-lg bg-black border border-silver-400/40 text-xs text-white"
                  >
                    <option value={0}>Select Section A player...</option>
                    {aStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.reg_no})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-gold-300 mb-1">Board {idx + 1} · B{idx + 1}</label>
                  <select
                    value={selectedB[idx] || 0}
                    onChange={(e) => {
                      const next = [...selectedB];
                      next[idx] = Number(e.target.value);
                      setSelectedB(next);
                    }}
                    className="w-full px-2 py-1.5 rounded-lg bg-black border border-gold-500/40 text-xs text-white"
                  >
                    <option value={0}>Select Section B player...</option>
                    {bStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.reg_no})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))}
          </div>

          <button
            onClick={confirmLineup}
            className="px-5 py-2.5 rounded-xl bg-gold-500 text-black font-bold text-sm hover:bg-gold-400 shadow-gold"
          >
            Confirm &amp; Lock Team Pairings (A1 vs B1 ... A{data.team.team_size} vs B{data.team.team_size})
          </button>
        </div>
      )}

      {/* Boards List */}
      <div className="space-y-3">
        <h3 className="font-display text-base font-bold text-gold-300 flex items-center gap-2">
          <Shield className="w-4 h-4" /> Team Matchups &amp; Live Boards
        </h3>
        {data.boards.length === 0 ? (
          <div className="rounded-2xl bg-panel gold-border p-10 text-center text-silver-400 text-sm">
            Team lineups have not been published yet. Admin can configure and lock the A vs B lineup above.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.boards.map((b) => (
              <div
                key={b.id}
                className={`rounded-2xl bg-panel border p-4 space-y-3 ${
                  b.is_tiebreak
                    ? 'border-amber-400 shadow-gold'
                    : b.status === 'live'
                    ? 'border-red-500/60'
                    : 'border-gold-500/35'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-bold text-gold-300">
                    {b.is_tiebreak ? 'TIEBREAK BLITZ' : `Board ${b.board_no}`} · {b.match_code}
                  </span>
                  <span className="uppercase font-semibold text-silver-300">
                    {b.status} {b.result ? `(${b.result})` : ''}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-black/50 p-2.5 border border-silver-400/20">
                    <div className="text-[10px] text-silver-400">
                      Section A ({b.white_section === 'A' ? '⬜ White' : '⬛ Black'})
                    </div>
                    <div className="font-semibold text-white truncate">{b.a_name}</div>
                    <div className="font-mono text-[10px] text-silver-500">{b.a_reg}</div>
                  </div>
                  <div className="rounded-lg bg-black/50 p-2.5 border border-gold-500/20">
                    <div className="text-[10px] text-gold-300">
                      Section B ({b.white_section === 'B' ? '⬜ White' : '⬛ Black'})
                    </div>
                    <div className="font-semibold text-white truncate">{b.b_name}</div>
                    <div className="font-mono text-[10px] text-silver-500">{b.b_reg}</div>
                  </div>
                </div>

                {user && (b.white_code || b.black_code) && (
                  <div className="text-[11px] font-mono text-gold-300 bg-black/40 px-2.5 py-1.5 rounded">
                    Codes — White: {b.white_code} | Black: {b.black_code}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    onClick={() => onSelectTeamMatch(b.id)}
                    className="px-3 py-1.5 rounded-lg border border-gold-500/40 text-gold-300 text-xs hover:bg-gold-500/15"
                  >
                    Open Interactive Board
                  </button>

                  {user && b.status === 'scheduled' && (
                    <div className="flex items-center gap-1.5">
                      {user.role === 'admin' && referees.length > 0 && (
                        <select
                          value={b.referee_id || ''}
                          onChange={(e) => e.target.value && assignTeamReferee(b.id, Number(e.target.value))}
                          className="px-2 py-1 rounded bg-black border border-gold-500/30 text-xs text-white"
                        >
                          <option value="">Assign ref...</option>
                          {referees.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.full_name}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        onClick={() => startTeamBoard(b.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500 text-black font-semibold text-xs"
                      >
                        <Play className="w-3 h-3" /> Start
                      </button>
                    </div>
                  )}
                </div>

                {user && ['live', 'awaiting', 'scheduled'].includes(b.status) && (
                  <div className="pt-2 border-t border-white/10 space-y-2">
                    <input
                      value={reasonByBoard[b.id] || ''}
                      onChange={(e) => setReasonByBoard({ ...reasonByBoard, [b.id]: e.target.value })}
                      placeholder="Confirmation / override reason (required if manual)"
                      className="w-full px-2.5 py-1 rounded bg-black border border-white/15 text-xs text-white"
                    />
                    <div className="flex gap-1.5">
                      {(['1-0', '1/2-1/2', '0-1'] as const).map((res) => (
                        <button
                          key={res}
                          onClick={() => confirmTeamResult(b.id, res)}
                          className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded bg-gold-500/20 border border-gold-500/40 text-gold-300 text-xs hover:bg-gold-500 hover:text-black"
                        >
                          <CheckCircle2 className="w-3 h-3" /> {res}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
};
