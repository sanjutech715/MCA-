import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Crown, Radio, ShieldCheck, Sparkles } from 'lucide-react';
import { api } from '../api';
import type { MatchSummary, RoundInfo, TournamentStats } from '../types';

interface BracketResponse {
  tournament: TournamentStats & {
    champion_name?: string;
    champion_reg?: string;
    champion_section?: string;
    runner_up_name?: string;
  };
  rounds: RoundInfo[];
  matches: MatchSummary[];
}

export const BracketView: React.FC<{
  refreshSignal: number;
  onSelectMatch: (matchId: number) => void;
}> = ({ refreshSignal, onSelectMatch }) => {
  const [data, setData] = useState<BracketResponse | null>(null);
  const [roundFilter, setRoundFilter] = useState<number | 'all'>('all');

  useEffect(() => {
    api<BracketResponse>('/bracket')
      .then(setData)
      .catch(() => {});
  }, [refreshSignal]);

  if (!data) {
    return (
      <div className="rounded-2xl bg-panel gold-border p-10 text-center text-silver-400">
        Loading tournament bracket...
      </div>
    );
  }

  const byRound = new Map<number, MatchSummary[]>();
  for (const m of data.matches) {
    const arr = byRound.get(m.round) || [];
    arr.push(m);
    byRound.set(m.round, arr);
  }

  const visibleRounds = data.rounds.filter(
    (r) => roundFilter === 'all' || r.number === roundFilter
  );

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5">
      {/* Live Status Bar */}
      <div className="rounded-2xl bg-panel gold-border p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider ${
              data.tournament.status === 'running'
                ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                : data.tournament.status === 'complete'
                ? 'bg-gold-500/20 text-gold-300 border border-gold-500/50'
                : 'bg-slate-800 text-silver-300 border border-white/10'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${data.tournament.status === 'running' ? 'animate-pulse' : ''}`} />
            Tournament: {data.tournament.status}
          </div>
          {data.tournament.draw_locked && (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-300">
              <ShieldCheck className="w-4 h-4" /> Draw Locked &amp; Cryptographically Audited
            </span>
          )}
        </div>

        {data.rounds.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setRoundFilter('all')}
              className={`px-3 py-1 rounded-lg text-xs font-medium border ${
                roundFilter === 'all'
                  ? 'bg-gold-500 text-black border-gold-400'
                  : 'border-gold-500/30 text-silver-300 hover:bg-gold-500/10'
              }`}
            >
              All Rounds
            </button>
            {data.rounds.map((r) => (
              <button
                key={r.id}
                onClick={() => setRoundFilter(r.number)}
                className={`px-3 py-1 rounded-lg text-xs font-medium border ${
                  roundFilter === r.number
                    ? 'bg-gold-500 text-black border-gold-400'
                    : 'border-gold-500/30 text-silver-300 hover:bg-gold-500/10'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {data.tournament.champion_name && (
        <motion.div
          initial={{ scale: 0.96, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="rounded-2xl bg-gradient-to-r from-gold-600/20 via-gold-500/15 to-gold-600/20 gold-border-strong p-5 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3">
            <Crown className="w-8 h-8 text-gold-300" />
            <div>
              <div className="text-xs uppercase tracking-widest text-gold-300">
                MCA Chess Champion 2026
              </div>
              <div className="text-xl font-display font-bold text-white">
                {data.tournament.champion_name} (Section {data.tournament.champion_section})
              </div>
            </div>
          </div>
          {data.tournament.runner_up_name && (
            <div className="text-sm text-silver-300">
              Runner-up: <span className="text-white font-semibold">{data.tournament.runner_up_name}</span>
            </div>
          )}
        </motion.div>
      )}

      {data.rounds.length === 0 ? (
        <div className="rounded-2xl bg-panel gold-border p-12 text-center space-y-2">
          <Sparkles className="w-8 h-8 text-gold-400 mx-auto" />
          <h3 className="font-display text-lg text-gold-300">Bracket Not Published Yet</h3>
          <p className="text-sm text-silver-400 max-w-md mx-auto">
            Once registration closes and the admin executes the cryptographically secure random draw, all knockout rounds and live pairings will appear here.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto pb-4">
          <div className="flex gap-8 min-w-max items-start">
            {visibleRounds.map((round, roundIdx) => {
              const matches = byRound.get(round.number) || [];
              const isLastColumn = roundIdx === visibleRounds.length - 1;
              return (
                <div key={round.id} className="w-72 flex-shrink-0 space-y-3">
                  <div className="rounded-xl bg-panel gold-border px-4 py-2.5 flex items-center justify-between">
                    <div>
                      <h3 className="font-display text-sm font-bold text-gold-300">
                        {round.label}
                      </h3>
                      <p className="text-[11px] text-silver-500">
                        {matches.length} {matches.length === 1 ? 'Match' : 'Matches'}
                      </p>
                    </div>
                    <span
                      className="text-[10px] font-mono text-gold-400/70 bg-black/50 px-2 py-0.5 rounded"
                      title={`Audit Seed: ${round.seed}`}
                    >
                      seed:{round.seed.slice(0, 6)}
                    </span>
                  </div>

                  <div className="space-y-4">
                    {matches.map((m, mIdx) => {
                      const whiteWon = m.winner_id && m.winner_id === m.white_id;
                      const blackWon = m.winner_id && m.winner_id === m.black_id;
                      return (
                        <motion.div
                          key={m.id}
                          initial={{ opacity: 0, x: -16 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: Math.min(mIdx * 0.02, 0.3) }}
                          onClick={() => !m.is_bye && onSelectMatch(m.id)}
                          className={`relative rounded-xl bg-[#0b0c12] border transition p-3 ${
                            m.status === 'live'
                              ? 'border-red-500/60 shadow-[0_0_16px_rgba(239,68,68,0.22)] cursor-pointer'
                              : m.is_bye
                              ? 'border-gold-500/25 opacity-90'
                              : 'border-gold-500/35 hover:border-gold-400 cursor-pointer'
                          }`}
                        >
                          {/* Animated Connecting Line to Next Round */}
                          {!isLastColumn && roundFilter === 'all' && (
                            <motion.div
                              initial={{ scaleX: 0 }}
                              animate={{ scaleX: 1 }}
                              transition={{ duration: 0.5 }}
                              style={{ originX: 0 }}
                              className="hidden md:block absolute -right-8 top-1/2 w-8 h-[2px] bg-gradient-to-r from-gold-400 to-gold-500/30 shadow-[0_0_8px_rgba(212,175,55,0.6)] pointer-events-none"
                            />
                          )}

                          <div className="flex items-center justify-between text-[11px] mb-2">
                            <span className="font-mono text-gold-400 font-semibold">{m.code}</span>
                            <span
                              className={`uppercase font-semibold ${
                                m.status === 'live'
                                  ? 'text-red-400 animate-pulse'
                                  : m.status === 'confirmed'
                                  ? 'text-emerald-400'
                                  : m.status === 'awaiting'
                                  ? 'text-amber-400'
                                  : 'text-silver-500'
                              }`}
                            >
                              {m.is_bye ? 'BYE ADVANCE' : m.status === 'live' ? '● LIVE' : m.status}
                            </span>
                          </div>

                          {/* White Player Row */}
                          <div
                            className={`flex items-center justify-between py-1.5 px-2 rounded-lg text-xs ${
                              whiteWon
                                ? 'bg-gold-500/15 text-gold-300 font-bold border border-gold-500/30'
                                : m.winner_id
                                ? 'text-silver-500 line-through opacity-60'
                                : 'text-white'
                            }`}
                          >
                            <div className="truncate pr-2">
                              <span className="mr-1.5">{whiteWon ? '♔' : '⬜'}</span>
                              {m.wn}
                              <span className="block text-[10px] text-silver-500 font-mono">
                                {m.wr}
                              </span>
                            </div>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                m.ws === 'A' ? 'bg-silver-400 text-black' : 'bg-gold-500 text-black'
                              }`}
                            >
                              {m.ws}
                            </span>
                          </div>

                          <div className="my-1 border-t border-white/5" />

                          {/* Black Player Row */}
                          <div
                            className={`flex items-center justify-between py-1.5 px-2 rounded-lg text-xs ${
                              blackWon
                                ? 'bg-gold-500/15 text-gold-300 font-bold border border-gold-500/30'
                                : m.winner_id && !m.is_bye
                                ? 'text-silver-500 line-through opacity-60'
                                : 'text-silver-200'
                            }`}
                          >
                            <div className="truncate pr-2">
                              <span className="mr-1.5">{blackWon ? '♚' : '⬛'}</span>
                              {m.is_bye ? 'BYE (Auto-Advance)' : m.bn}
                              {!m.is_bye && (
                                <span className="block text-[10px] text-silver-500 font-mono">
                                  {m.br}
                                </span>
                              )}
                            </div>
                            {m.bs && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  m.bs === 'A' ? 'bg-silver-400 text-black' : 'bg-gold-500 text-black'
                                }`}
                              >
                                {m.bs}
                              </span>
                            )}
                          </div>

                          {/* Animated Winner Advancement Pill */}
                          {m.winner_id && !m.is_bye && (
                            <motion.div
                              initial={{ opacity: 0, y: 4 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="mt-2 pt-1.5 border-t border-gold-500/20 flex items-center justify-between text-[11px] text-gold-300"
                            >
                              <span>♛ Advances: {whiteWon ? m.wn : m.bn}</span>
                              <span className="font-mono">{m.proposed_result}</span>
                            </motion.div>
                          )}
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </motion.div>
  );
};
