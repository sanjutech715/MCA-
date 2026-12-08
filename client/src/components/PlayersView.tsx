import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Search, Users } from 'lucide-react';
import { api } from '../api';
import type { Student } from '../types';

export const PlayersView: React.FC<{ refreshSignal: number }> = ({ refreshSignal }) => {
  const [students, setStudents] = useState<Student[]>([]);
  const [query, setQuery] = useState('');
  const [sectionFilter, setSectionFilter] = useState<'ALL' | 'A' | 'B'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'eligible' | 'active' | 'eliminated' | 'pending'>('ALL');

  useEffect(() => {
    api<Student[]>('/students')
      .then(setStudents)
      .catch(() => {});
  }, [refreshSignal]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter((s) => {
      if (sectionFilter !== 'ALL' && s.section !== sectionFilter) return false;
      if (statusFilter === 'eligible' && !s.verified) return false;
      if (statusFilter === 'pending' && s.verified) return false;
      if (statusFilter === 'active' && s.participant_status !== 'active') return false;
      if (statusFilter === 'eliminated' && s.participant_status !== 'eliminated') return false;
      if (q && !s.name.toLowerCase().includes(q) && !s.reg_no.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [students, query, sectionFilter, statusFilter]);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
      <div className="rounded-2xl bg-panel gold-border p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-gold-300 font-display font-bold">
          <Users className="w-5 h-5" />
          Registered MCA Players ({filtered.length} / {students.length})
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" aria-hidden="true" />
            <input
              aria-label="Search students by name or register number"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or reg no..."
              className="pl-9 pr-3 py-2 rounded-lg bg-black border border-gold-500/40 text-xs text-white focus:outline-none focus:border-gold-400"
            />
          </div>
          <select
            aria-label="Filter by section"
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value as 'ALL' | 'A' | 'B')}
            className="px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-xs text-white"
          >
            <option value="ALL">All Sections</option>
            <option value="A">Section A</option>
            <option value="B">Section B</option>
          </select>
          <select
            aria-label="Filter by tournament status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'ALL' | 'eligible' | 'active' | 'eliminated' | 'pending')
            }
            className="px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-xs text-white"
          >
            <option value="ALL">All Statuses</option>
            <option value="eligible">Verified / Eligible</option>
            <option value="active">Qualified / Active</option>
            <option value="eliminated">Eliminated</option>
            <option value="pending">Pending Verification</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-panel gold-border p-10 text-center text-silver-400 text-sm">
          No players match the current filters.
        </div>
      ) : (
        <div className="rounded-2xl bg-panel gold-border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-black/60 text-gold-300 text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">Player</th>
                  <th className="px-4 py-3">Register No</th>
                  <th className="px-4 py-3">Section</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3">Tournament Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3 flex items-center gap-3">
                      {s.photo_url ? (
                        <img
                          src={s.photo_url}
                          alt={s.name}
                          className="w-8 h-8 rounded-full object-cover border border-gold-500/40"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-gold-500/15 border border-gold-500/40 flex items-center justify-center text-xs font-bold text-gold-300">
                          {s.name.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <span className="font-medium text-white">{s.name}</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-silver-300">{s.reg_no}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-bold ${
                          s.section === 'A' ? 'bg-silver-400 text-black' : 'bg-gold-500 text-black'
                        }`}
                      >
                        Sec {s.section}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-silver-400 text-xs">{s.department}</td>
                    <td className="px-4 py-3 text-xs">
                      {s.verified ? (
                        <span className="text-emerald-400 font-medium">Verified</span>
                      ) : (
                        <span className="text-amber-400">Pending</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {s.participant_status === 'eliminated' ? (
                        <span className="text-rose-400">
                          Eliminated {s.eliminated_round ? `(R${s.eliminated_round})` : ''}
                        </span>
                      ) : s.participant_status === 'active' ? (
                        <span className="text-cyan-300 font-semibold">Active / Qualified</span>
                      ) : (
                        <span className="text-silver-500">Registered</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </motion.div>
  );
};
