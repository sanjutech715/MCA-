import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Award, Crown, Medal, Trophy } from 'lucide-react';
import { api } from '../api';
import type { LeaderboardEntry, LeaderboardResponse } from '../types';

export const LeaderboardView: React.FC<{ refreshSignal: number }> = ({ refreshSignal }) => {
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  useEffect(() => {
    api<LeaderboardResponse>('/leaderboard')
      .then(setData)
      .catch(() => {});
  }, [refreshSignal]);

  if (!data) {
    return (
      <div className="rounded-2xl bg-panel gold-border p-10 text-center text-silver-400">
        Loading tournament leaderboard...
      </div>
    );
  }

  const podium: Array<{
    title: string;
    entry: LeaderboardEntry | null;
    ring: string;
    badge: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      title: 'Overall Champion',
      entry: data.champion,
      ring: 'border-[#d4af37] bg-gradient-to-b from-[#d4af37]/20 to-panel shadow-gold-lg',
      badge: 'bg-gold-500 text-black',
      icon: Crown,
    },
    {
      title: 'Runner-Up',
      entry: data.runnerUp,
      ring: 'border-[#c0c6d0]/70 bg-gradient-to-b from-[#c0c6d0]/15 to-panel',
      badge: 'bg-silver-400 text-black',
      icon: Medal,
    },
    {
      title: 'Third Place / Semi-Finalist',
      entry: data.thirdPlace,
      ring: 'border-[#cd7f32]/70 bg-gradient-to-b from-[#cd7f32]/15 to-panel',
      badge: 'bg-[#cd7f32] text-black',
      icon: Award,
    },
  ];

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      {/* Top 3 Gold / Silver / Bronze Podium */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {podium.map((slot) => {
          const Icon = slot.icon;
          return (
            <div key={slot.title} className={`rounded-2xl border p-6 text-center space-y-2 ${slot.ring}`}>
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-black/50 border border-white/15 mx-auto">
                <Icon className="w-6 h-6 text-gold-300" />
              </div>
              <div className="text-xs uppercase tracking-widest text-silver-300">{slot.title}</div>
              {slot.entry ? (
                <>
                  <div className="text-xl font-display font-bold text-white">{slot.entry.name}</div>
                  <div className="text-xs font-mono text-silver-400">{slot.entry.reg_no}</div>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${slot.badge}`}>
                      Section {slot.entry.section}
                    </span>
                    <span className="text-xs text-gold-300 font-semibold">
                      {slot.entry.wins} {slot.entry.wins === 1 ? 'Win' : 'Wins'}
                    </span>
                  </div>
                </>
              ) : (
                <div className="text-sm text-silver-500 py-3">Awaiting Match Result</div>
              )}
            </div>
          );
        })}
      </div>

      {/* Semi-Finalists */}
      {data.semiFinalists.length > 0 && (
        <div className="rounded-2xl bg-panel gold-border p-5">
          <h3 className="font-display text-sm font-bold text-gold-300 mb-3 flex items-center gap-2">
            <Trophy className="w-4 h-4" /> Semi-Finalists
          </h3>
          <div className="flex flex-wrap gap-3">
            {data.semiFinalists.map((sf) => (
              <div
                key={sf.id}
                className="px-4 py-2 rounded-xl bg-black/60 border border-[#cd7f32]/40 text-sm flex items-center gap-2"
              >
                <span className="text-white font-semibold">{sf.name}</span>
                <span className="text-xs font-mono text-silver-400">({sf.reg_no})</span>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                    sf.section === 'A' ? 'bg-silver-400 text-black' : 'bg-gold-500 text-black'
                  }`}
                >
                  Sec {sf.section}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Full Standings & Match History */}
      <div className="rounded-2xl bg-panel gold-border overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <h3 className="font-display text-base font-bold text-gold-300">
            Tournament Standings &amp; Match History
          </h3>
          <span className="text-xs text-silver-400">Click any player row to view match history</span>
        </div>
        {data.standings.length === 0 ? (
          <p className="p-8 text-center text-sm text-silver-500">
            No tournament participants entered into the draw yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-black/60 text-gold-300 text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">#</th>
                  <th className="px-4 py-3">Player</th>
                  <th className="px-4 py-3">Reg No</th>
                  <th className="px-4 py-3">Section</th>
                  <th className="px-4 py-3">Wins</th>
                  <th className="px-4 py-3">Round Reached</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {data.standings.map((p, idx) => (
                  <React.Fragment key={p.id}>
                    <tr
                      onClick={() => setExpandedId(expandedId === p.id ? null : p.id)}
                      className="hover:bg-white/[0.03] cursor-pointer"
                    >
                      <td className="px-4 py-3 font-mono text-xs text-silver-400">{idx + 1}</td>
                      <td className="px-4 py-3 font-semibold text-white">{p.name}</td>
                      <td className="px-4 py-3 font-mono text-xs text-silver-400">{p.reg_no}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-bold ${
                            p.section === 'A' ? 'bg-silver-400 text-black' : 'bg-gold-500 text-black'
                          }`}
                        >
                          Sec {p.section}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-bold text-gold-300">{p.wins}</td>
                      <td className="px-4 py-3 text-xs text-silver-300">Round {p.maxRound || '-'}</td>
                      <td className="px-4 py-3 text-xs">
                        {data.champion?.id === p.id ? (
                          <span className="text-gold-300 font-bold">🥇 Champion</span>
                        ) : data.runnerUp?.id === p.id ? (
                          <span className="text-silver-300 font-bold">🥈 Runner-Up</span>
                        ) : p.participant_status === 'eliminated' ? (
                          <span className="text-rose-400">Eliminated</span>
                        ) : (
                          <span className="text-emerald-400">Active</span>
                        )}
                      </td>
                    </tr>
                    {expandedId === p.id && (
                      <tr className="bg-black/40">
                        <td colSpan={7} className="px-6 py-3">
                          {p.matches.length === 0 ? (
                            <span className="text-xs text-silver-500">No confirmed matches yet.</span>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              {p.matches.map((hm, i) => (
                                <span
                                  key={i}
                                  className={`px-3 py-1 rounded-lg text-xs border ${
                                    hm.result === 'WIN'
                                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                      : hm.result === 'LOSS'
                                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                                      : 'border-gold-500/40 bg-gold-500/10 text-gold-300'
                                  }`}
                                >
                                  {hm.code} ({hm.round}): {hm.result} vs {hm.opponent}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </motion.div>
  );
};
