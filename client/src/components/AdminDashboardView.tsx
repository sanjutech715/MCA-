import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CheckCircle,
  Download,
  FileSpreadsheet,
  KeyRound,
  Lock,
  LogOut,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Timer,
  Trash2,
  UserCheck,
  UserPlus,
  Edit3,
} from 'lucide-react';
import { api, downloadWithAuth, setAuthSession } from '../api';
import type {
  AuditLogEntry,
  AuthUser,
  FairPlayReport,1
  MatchSummary,
  RefereeInfo,
  SectionCode,
  Student,
  TournamentStats,
} from '../types';

export const AdminDashboardView: React.FC<{
  user: AuthUser | null;
  stats: TournamentStats | null;
  refreshSignal: number;
  onAuthChange: (user: AuthUser | null) => void;
  onDataChange: () => void;
  onOpenMatch: (matchId: number) => void;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ user, stats, refreshSignal, onAuthChange, onDataChange, onOpenMatch, onToast }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [subTab, setSubTab] = useState<'controls' | 'students' | 'matches' | 'reports' | 'audit'>('matches');

  const [students, setStudents] = useState<Student[]>([]);
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [referees, setReferees] = useState<RefereeInfo[]>([]);
  const [reports, setReports] = useState<FairPlayReport[]>([]);
  const [auditData, setAuditData] = useState<{ chainValid: boolean; logs: AuditLogEntry[] } | null>(null);

  // Form states
  const [capInput, setCapInput] = useState(125);
  const [timeMins, setTimeMins] = useState(10);
  const [csvText, setCsvText] = useState('');
  const [resetText, setResetText] = useState('');

  const [newStuName, setNewStuName] = useState('');
  const [newStuReg, setNewStuReg] = useState('');
  const [newStuSec, setNewStuSec] = useState<SectionCode>('A');
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [showEliminatedOnly, setShowEliminatedOnly] = useState(false);

  const [refUser, setRefUser] = useState('');
  const [refPass, setRefPass] = useState('');
  const [refName, setRefName] = useState('');

  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [resolutions, setResolutions] = useState<Record<number, string>>({});
  const [autoAssignRef, setAutoAssignRef] = useState(true);
  const [currPwd, setCurrPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');

  async function loadAll() {
    if (!user) return;
    try {
      const m = await api<MatchSummary[]>('/admin/matches');
      setMatches(m);
      const rps = await api<FairPlayReport[]>('/admin/reports');
      setReports(rps);

      if (user.role === 'admin') {
        const [st, rf, au] = await Promise.all([
          api<Student[]>('/students'),
          api<RefereeInfo[]>('/admin/referees'),
          api<{ chainValid: boolean; logs: AuditLogEntry[] }>('/admin/audit'),
        ]);
        setStudents(st);
        setReferees(rf);
        setAuditData(au);
      }
    } catch (e) {
      if (e instanceof Error && e.message === 'unauthorized') {
        setAuthSession('', '');
        onAuthChange(null);
      }
    }
  }

  useEffect(() => {
    if (stats) {
      setCapInput(stats.participant_cap);
      setTimeMins(Math.round(stats.time_ms / 60000));
    }
  }, [stats?.participant_cap, stats?.time_ms]);

  useEffect(() => {
    if (user) loadAll();
  }, [user?.id, refreshSignal]);

  useEffect(() => {
    if (!editingStudent) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditingStudent(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editingStudent]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api<{ token: string; user: AuthUser }>('/auth/login', {
        method: 'POST',
        body: { username, password },
      });
      setAuthSession(res.token, JSON.stringify(res.user));
      onAuthChange(res.user);
      setUsername('');
      setPassword('');
      onToast(`Signed in as ${res.user.username} (${res.user.role})`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Login failed', true);
    }
  }

  function handleLogout() {
    setAuthSession('', '');
    onAuthChange(null);
    onToast('Logged out');
  }

  async function runAction(path: string, body: unknown, successMsg: string, method = 'POST') {
    try {
      const res = await api<Record<string, unknown>>(path, { method, body });
      onToast(successMsg);
      onDataChange();
      await loadAll();
      return res;
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Action failed', true);
      return null;
    }
  }

  async function handleFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await api<{ imported: number; skipped: string[] }>('/admin/import', {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      onToast(`Imported ${res.imported} students (${res.skipped.length} skipped)`);
      onDataChange();
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Import failed', true);
    } finally {
      e.target.value = '';
    }
  }

  if (!user) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-md mx-auto rounded-2xl bg-panel gold-border-strong p-8 space-y-5"
      >
        <div className="text-center space-y-1">
          <Lock className="w-8 h-8 text-gold-400 mx-auto" />
          <h2 className="font-display text-xl font-bold text-gold-300">
            Admin &amp; Referee Portal
          </h2>
          <p className="text-xs text-silver-400">
            Role-based access control for Tournament Administrators and Match Referees.
          </p>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-xs text-silver-400 mb-1">Username</label>
            <input
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin or referee username"
              className="w-full px-3 py-2.5 rounded-lg bg-black border border-gold-500/40 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-silver-400 mb-1">Password</label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2.5 rounded-lg bg-black border border-gold-500/40 text-sm text-white"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-gold-500 text-black font-bold text-sm hover:bg-gold-400 shadow-gold"
          >
            Sign In
          </button>
        </form>
      </motion.div>
    );
  }

  const displayedStudents = showEliminatedOnly
    ? students.filter((s) => s.participant_status === 'eliminated')
    : students;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5">
      {/* Header Bar */}
      <div className="rounded-2xl bg-panel gold-border p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-gold-500 text-black text-xs font-bold uppercase">
              {user.role}
            </span>
            <span className="font-display font-bold text-white">{user.fullName || user.username}</span>
          </div>
          <p className="text-xs text-silver-400 mt-0.5">
            Every administrative action is cryptographically logged.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user.role === 'admin' && (
            <>
              <button
                onClick={() => downloadWithAuth('/admin/export.csv', 'mca-chess-results.csv')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gold-500/40 text-gold-300 text-xs hover:bg-gold-500/15"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
              <button
                onClick={() => downloadWithAuth('/admin/export.pdf', 'mca-chess-report.pdf')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gold-500/40 text-gold-300 text-xs hover:bg-gold-500/15"
              >
                <Download className="w-3.5 h-3.5" /> Export PDF
              </button>
            </>
          )}
          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-300 text-xs hover:bg-rose-500/15"
          >
            <LogOut className="w-3.5 h-3.5" /> Logout
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['matches', 'Matches & Referees'],
            ...(user.role === 'admin'
              ? [
                  ['controls', 'Tournament Controls & Draw'],
                  ['students', 'Students & Import'],
                ]
              : []),
            ['reports', `Fair-Play & Appeals (${reports.filter((r) => r.status === 'open').length})`],
            ...(user.role === 'admin' ? [['audit', 'Audit Log']] : []),
          ] as Array<[typeof subTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setSubTab(key)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border transition ${
              subTab === key
                ? 'bg-gold-500 text-black border-gold-400 shadow-gold'
                : 'bg-panel border-gold-500/30 text-silver-300 hover:border-gold-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB: CONTROLS */}
      {subTab === 'controls' && user.role === 'admin' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-2xl bg-panel gold-border p-5 space-y-4">
            <h3 className="font-display font-bold text-gold-300">Tournament Configuration</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-silver-400 mb-1">Participant Cap (124 / 125 / Any)</label>
                <input
                  type="number"
                  min={2}
                  value={capInput}
                  onChange={(e) => setCapInput(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-silver-400 mb-1">Default Time Control (Min)</label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={timeMins}
                  onChange={(e) => setTimeMins(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-sm text-white"
                />
              </div>
            </div>
            <button
              onClick={() =>
                runAction(
                  '/admin/settings',
                  { participant_cap: capInput, time_minutes: timeMins },
                  'Tournament settings saved'
                )
              }
              className="px-4 py-2 rounded-lg bg-gold-500 text-black font-semibold text-xs hover:bg-gold-400"
            >
              Save Settings
            </button>

            <hr className="border-white/10" />

            <h4 className="font-display text-sm font-bold text-gold-300">Registration &amp; Draw</h4>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => runAction('/admin/registration', { status: 'open' }, 'Registration opened')}
                className="px-3 py-2 rounded-lg border border-emerald-500/50 text-emerald-300 text-xs hover:bg-emerald-500/15"
              >
                Open Registration
              </button>
              <button
                onClick={() => runAction('/admin/registration', { status: 'closed' }, 'Registration closed')}
                className="px-3 py-2 rounded-lg border border-amber-500/50 text-amber-300 text-xs hover:bg-amber-500/15"
              >
                Close Registration
              </button>
              <button
                onClick={() => runAction('/admin/verify', { all: true }, 'All registered students verified')}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-cyan-500/50 text-cyan-300 text-xs hover:bg-cyan-500/15"
              >
                <UserCheck className="w-3.5 h-3.5" /> Verify All Students
              </button>
            </div>

            <button
              onClick={async () => {
                const res = await runAction(
                  '/admin/draw',
                  {},
                  'Fair cryptographic Round 1 draw generated & published!'
                );
                if (res) onToast(`Seed: ${String(res.seed).slice(0, 12)}... (${res.players} players)`);
              }}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-gold-500 to-gold-400 text-black font-bold text-sm hover:brightness-110 shadow-gold inline-flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" /> Generate / Pre-Start Redraw Bracket
            </button>

            <div className="rounded-xl bg-gold-500/10 border border-gold-500/40 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-sm font-bold text-gold-300 flex items-center gap-1.5">
                  <Timer className="w-4 h-4" /> 10 → 1 Reverse Countdown Launch
                </span>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoAssignRef}
                  onChange={(e) => setAutoAssignRef(e.target.checked)}
                  className="accent-[#d4af37]"
                />
                Auto-assign active referee / Chief Arbiter to unassigned matches
              </label>
              <button
                type="button"
                onClick={() =>
                  runAction(
                    '/admin/countdown/start',
                    { scope: 'round', seconds: 10, autoAssignReferee: autoAssignRef },
                    '10 → 1 reverse countdown started for all scheduled round matches!'
                  )
                }
                className="w-full py-2.5 rounded-xl bg-emerald-500 text-black font-bold text-sm hover:bg-emerald-400 transition inline-flex items-center justify-center gap-2"
              >
                <Timer className="w-4 h-4" /> Start Tournament Round (10 → 1 Countdown)
              </button>
            </div>
            <p className="text-[11px] text-silver-400">
              Prioritizes Section A vs Section B in Round 1 using HMAC-SHA256 seeded Fisher-Yates shuffle. Locked permanently once any match starts.
            </p>
          </div>

          <div className="rounded-2xl bg-panel gold-border p-5 space-y-5">
            <div>
              <h3 className="font-display font-bold text-gold-300 mb-3">Create Referee Account</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  value={refName}
                  onChange={(e) => setRefName(e.target.value)}
                  placeholder="Full Name"
                  className="px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-xs text-white"
                />
                <input
                  value={refUser}
                  onChange={(e) => setRefUser(e.target.value)}
                  placeholder="Username"
                  className="px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-xs text-white"
                />
                <input
                  type="password"
                  value={refPass}
                  onChange={(e) => setRefPass(e.target.value)}
                  placeholder="Password (6+ chars)"
                  className="px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-xs text-white"
                />
              </div>
              <button
                onClick={async () => {
                  const res = await runAction(
                    '/admin/users',
                    { username: refUser, password: refPass, full_name: refName || refUser, role: 'referee' },
                    'Referee account created'
                  );
                  if (res) {
                    setRefUser('');
                    setRefPass('');
                    setRefName('');
                  }
                }}
                className="mt-2 px-4 py-2 rounded-lg bg-gold-500 text-black font-semibold text-xs"
              >
                Add Referee
              </button>
              <div className="mt-3 flex flex-wrap gap-2">
                {referees.map((r) => (
                  <span key={r.id} className="px-2.5 py-1 rounded-lg bg-black/60 border border-white/10 text-xs text-silver-300">
                    #{r.id} {r.full_name} (@{r.username})
                  </span>
                ))}
              </div>
            </div>

            <hr className="border-white/10" />

            <div className="rounded-xl bg-black/40 border border-white/10 p-4 space-y-2">
              <h4 className="font-display text-sm font-bold text-gold-300 flex items-center gap-1.5">
                <KeyRound className="w-4 h-4" /> Change Account Password
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="password"
                  aria-label="Current password"
                  value={currPwd}
                  onChange={(e) => setCurrPwd(e.target.value)}
                  placeholder="Current password"
                  className="px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-xs text-white"
                />
                <input
                  type="password"
                  aria-label="New password (minimum 8 characters)"
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  placeholder="New password (8+ chars)"
                  className="px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-xs text-white"
                />
              </div>
              <button
                type="button"
                onClick={async () => {
                  const res = await runAction(
                    '/auth/change-password',
                    { current_password: currPwd, new_password: newPwd },
                    'Password updated successfully'
                  );
                  if (res) {
                    setCurrPwd('');
                    setNewPwd('');
                  }
                }}
                className="px-4 py-1.5 rounded-lg border border-gold-500/50 text-gold-300 text-xs hover:bg-gold-500/15"
              >
                Update Password
              </button>
            </div>

            <div className="rounded-xl bg-rose-950/20 border border-rose-500/40 p-4 space-y-2">
              <h4 className="font-display text-sm font-bold text-rose-300">Danger Zone: Reset Tournament</h4>
              <p className="text-xs text-rose-200/80">
                Clears all rounds, matches, and team boards while preserving the immutable audit log. Type{' '}
                <code className="font-mono text-white">RESET TOURNAMENT</code> to confirm.
              </p>
              <div className="flex gap-2">
                <input
                  value={resetText}
                  onChange={(e) => setResetText(e.target.value)}
                  placeholder="Type RESET TOURNAMENT"
                  className="flex-1 px-3 py-2 rounded-lg bg-black border border-rose-500/40 text-xs text-white"
                />
                <button
                  onClick={async () => {
                    const res = await runAction('/admin/reset', { confirm: resetText }, 'Tournament reset');
                    if (res) setResetText('');
                  }}
                  className="px-4 py-2 rounded-lg bg-rose-600 text-white font-semibold text-xs hover:bg-rose-500"
                >
                  Reset
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: STUDENTS & IMPORT */}
      {subTab === 'students' && user.role === 'admin' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl bg-panel gold-border p-5 space-y-3">
              <h3 className="font-display font-bold text-gold-300 flex items-center gap-2">
                <UserPlus className="w-4 h-4" /> Add Student Directly
              </h3>
              <div className="grid grid-cols-3 gap-2">
                <input
                  value={newStuName}
                  onChange={(e) => setNewStuName(e.target.value)}
                  placeholder="Student Name"
                  className="px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-xs text-white"
                />
                <input
                  value={newStuReg}
                  onChange={(e) => setNewStuReg(e.target.value.toUpperCase())}
                  placeholder="Reg No"
                  className="px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-xs text-white font-mono"
                />
                <select
                  value={newStuSec}
                  onChange={(e) => setNewStuSec(e.target.value as SectionCode)}
                  className="px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-xs text-white"
                >
                  <option value="A">Section A</option>
                  <option value="B">Section B</option>
                </select>
              </div>
              <button
                onClick={async () => {
                  const res = await runAction(
                    '/admin/students',
                    { name: newStuName, reg_no: newStuReg, section: newStuSec, verified: true },
                    'Student added'
                  );
                  if (res) {
                    setNewStuName('');
                    setNewStuReg('');
                  }
                }}
                className="px-4 py-2 rounded-lg bg-gold-500 text-black font-semibold text-xs"
              >
                Add &amp; Verify Student
              </button>
            </div>

            <div className="rounded-2xl bg-panel gold-border p-5 space-y-3">
              <h3 className="font-display font-bold text-gold-300 flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4" /> Import CSV or Excel (.xlsx / .csv)
              </h3>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={handleFileImport}
                className="w-full text-xs text-silver-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-gold-500 file:text-black file:font-semibold"
              />
              <textarea
                rows={3}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder="Or paste CSV lines: name,reg_no,section (e.g. Priya Nair,MCA26A01,A)"
                className="w-full px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-xs text-white font-mono"
              />
              <button
                onClick={async () => {
                  const res = await runAction('/admin/import', { csv: csvText }, 'CSV imported');
                  if (res) setCsvText('');
                }}
                className="px-4 py-2 rounded-lg border border-gold-500/50 text-gold-300 text-xs font-semibold hover:bg-gold-500/15"
              >
                Import Pasted CSV
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-panel gold-border overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <span className="font-display text-sm font-bold text-gold-300">
                Student Roster ({displayedStudents.length})
              </span>
              <label className="flex items-center gap-2 text-xs text-silver-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showEliminatedOnly}
                  onChange={(e) => setShowEliminatedOnly(e.target.checked)}
                  className="accent-[#d4af37]"
                />
                Show Eliminated Students Only
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-black/60 text-gold-300 uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Name</th>
                    <th className="px-4 py-2.5">Reg No</th>
                    <th className="px-4 py-2.5">Sec</th>
                    <th className="px-4 py-2.5">Verified</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {displayedStudents.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-2 text-white font-medium">{s.name}</td>
                      <td className="px-4 py-2 font-mono text-silver-300">{s.reg_no}</td>
                      <td className="px-4 py-2">{s.section}</td>
                      <td className="px-4 py-2">{s.verified ? 'Yes' : 'No'}</td>
                      <td className="px-4 py-2">{s.participant_status || 'registered'}</td>
                      <td className="px-4 py-2 flex items-center gap-2">
                        {!s.verified && (
                          <button
                            onClick={() => runAction('/admin/verify', { ids: [s.id] }, 'Verified')}
                            className="text-emerald-400 hover:underline"
                          >
                            Verify
                          </button>
                        )}
                        <button
                          onClick={() => setEditingStudent(s)}
                          className="text-gold-300 hover:text-gold-200"
                          title="Edit student"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {!stats?.draw_locked && stats?.reg_status === 'open' && (
                          <button
                            onClick={() =>
                              runAction(`/admin/students/${s.id}`, {}, 'Student removed', 'DELETE')
                            }
                            className="text-rose-400 hover:text-rose-300"
                            title="Remove student"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB: MATCHES & REFEREES */}
      {subTab === 'matches' && (
        <div className="space-y-3">
          {user.role === 'admin' && matches.some((m) => m.status === 'scheduled' && !m.is_bye) && (
            <div className="rounded-2xl bg-panel gold-border p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-display text-sm font-bold text-gold-300">
                  Synchronized Tournament Start (10 → 1 Countdown)
                </div>
                <p className="text-xs text-slate-300">
                  Triggers a live 10-to-1 reverse countdown for all players and spectators, then opens chessboards automatically.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoAssignRef}
                    onChange={(e) => setAutoAssignRef(e.target.checked)}
                    className="accent-[#d4af37]"
                  />
                  Auto-assign refs
                </label>
                <button
                  type="button"
                  onClick={() =>
                    runAction(
                      '/admin/countdown/start',
                      { scope: 'round', seconds: 10, autoAssignReferee: autoAssignRef },
                      '10 → 1 reverse countdown launched!'
                    )
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500 text-black font-bold text-xs hover:bg-emerald-400"
                >
                  <Timer className="w-4 h-4" /> Start Round (10 → 1 Countdown)
                </button>
              </div>
            </div>
          )}

          <div className="rounded-2xl bg-panel gold-border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-black/60 text-gold-300 uppercase">
                <tr>
                  <th className="px-3 py-3">Match</th>
                  <th className="px-3 py-3">Players</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Match Codes (W / B)</th>
                  <th className="px-3 py-3">Referee / Schedule</th>
                  <th className="px-3 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {matches.map((m) => (
                  <tr key={m.id} className="hover:bg-white/[0.02]">
                    <td className="px-3 py-3 font-mono font-bold text-gold-300">
                      <button onClick={() => onOpenMatch(m.id)} className="hover:underline">
                        {m.code}
                      </button>
                      <span className="block text-[10px] text-silver-500 font-sans">{m.round_label}</span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="text-white">
                        ⬜ {m.wn} ({m.ws})
                      </div>
                      <div className="text-silver-400">
                        ⬛ {m.is_bye ? 'BYE' : `${m.bn} (${m.bs})`}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span className="uppercase font-semibold">{m.status}</span>
                      {m.proposed_result && (
                        <span className="block text-amber-300">Result: {m.proposed_result}</span>
                      )}
                      {m.stage > 0 && (
                        <span className="block text-cyan-300">Tiebreak Stage {m.stage}</span>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono text-gold-300">
                      {m.is_bye ? '-' : `${m.white_code} / ${m.black_code}`}
                    </td>
                    <td className="px-3 py-3">
                      {!m.is_bye && user.role === 'admin' && m.status !== 'confirmed' ? (
                        <div className="space-y-1.5">
                          <select
                            aria-label={`Assign referee for ${m.code}`}
                            value={m.referee_id || ''}
                            onChange={(e) =>
                              e.target.value &&
                              runAction(
                                `/admin/matches/${m.id}/schedule`,
                                { referee_id: Number(e.target.value) },
                                'Referee assigned'
                              )
                            }
                            className="w-full px-2 py-1 rounded bg-black border border-gold-500/30 text-white"
                          >
                            <option value="">Assign referee...</option>
                            {referees.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.full_name}
                              </option>
                            ))}
                          </select>
                          <input
                            type="datetime-local"
                            aria-label={`Schedule time for ${m.code}`}
                            defaultValue={m.scheduled_at ? new Date(m.scheduled_at).toISOString().slice(0, 16) : ''}
                            onBlur={(e) =>
                              e.target.value &&
                              runAction(
                                `/admin/matches/${m.id}/schedule`,
                                { scheduled_at: e.target.value },
                                'Match schedule updated'
                              )
                            }
                            className="w-full px-2 py-1 rounded bg-black border border-white/15 text-[11px] text-slate-300"
                          />
                        </div>
                      ) : (
                        <span>{m.referee_name || '-'}</span>
                      )}
                    </td>
                    <td className="px-3 py-3 space-y-1.5">
                      {m.status === 'scheduled' && !m.is_bye && (
                        <div className="flex flex-wrap gap-1">
                          <button
                            onClick={() => runAction(`/matches/${m.id}/start`, {}, `${m.code} started`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500 text-black font-semibold"
                          >
                            <Play className="w-3 h-3" /> Start
                          </button>
                          <button
                            onClick={() =>
                              runAction(
                                '/admin/countdown/start',
                                { scope: 'match', matchId: m.id, seconds: 10, autoAssignReferee: autoAssignRef },
                                `10s countdown started for ${m.code}`
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-gold-500/50 text-gold-300 font-semibold hover:bg-gold-500/15"
                          >
                            <Timer className="w-3 h-3" /> 10s
                          </button>
                        </div>
                      )}
                      {['live', 'awaiting', 'disputed'].includes(m.status) && (
                        <div className="space-y-1">
                          <input
                            value={reasons[m.id] || ''}
                            onChange={(e) => setReasons({ ...reasons, [m.id]: e.target.value })}
                            placeholder="Reason (required for override)"
                            className="w-44 px-2 py-1 rounded bg-black border border-white/20 text-[11px] text-white"
                          />
                          <div className="flex flex-wrap gap-1">
                            {(['1-0', '1/2-1/2', '0-1'] as const).map((r) => (
                              <button
                                key={r}
                                onClick={() =>
                                  runAction(
                                    `/matches/${m.id}/confirm`,
                                    { result: r, reason: reasons[m.id] || '' },
                                    `${m.code} result ${r} confirmed`
                                  )
                                }
                                className="px-2 py-0.5 rounded bg-gold-500/20 border border-gold-500/40 text-gold-300 hover:bg-gold-500 hover:text-black"
                              >
                                {r}
                              </button>
                            ))}
                            <button
                              onClick={() => {
                                const d = window.prompt('Describe suspicious activity (never auto-accuses):');
                                if (d) {
                                  runAction(
                                    `/matches/${m.id}/report`,
                                    { category: 'suspicious_activity', details: d },
                                    'Fair-play report logged'
                                  );
                                }
                              }}
                              className="px-2 py-0.5 rounded border border-rose-500/40 text-rose-300 hover:bg-rose-500/20"
                            >
                              Report
                            </button>
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      )}

      {/* TAB: FAIR PLAY REPORTS */}
      {subTab === 'reports' && (
        <div className="space-y-3">
          {reports.length === 0 ? (
            <div className="rounded-2xl bg-panel gold-border p-8 text-center text-sm text-silver-400">
              No fair-play reports or disputes have been filed.
            </div>
          ) : (
            reports.map((fp) => (
              <div key={fp.id} className="rounded-2xl bg-panel gold-border p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-gold-300 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4" />
                    {fp.category.replace('_', ' ').toUpperCase()} · Match {fp.match_code || 'General'}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-black/60 border border-white/15 uppercase text-silver-300">
                    {fp.status}
                  </span>
                </div>
                <p className="text-sm text-white">{fp.details}</p>
                <p className="text-xs text-silver-400">
                  Reported by: {fp.reporter} ({fp.reporter_role}) · {new Date(fp.created_at).toLocaleString()}
                </p>
                {fp.resolution && (
                  <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded p-2">
                    Resolution ({fp.resolved_by}): {fp.resolution}
                  </p>
                )}
                {user.role === 'admin' && fp.status !== 'resolved' && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    <input
                      value={resolutions[fp.id] || ''}
                      onChange={(e) => setResolutions({ ...resolutions, [fp.id]: e.target.value })}
                      placeholder="Enter arbiter investigation findings & resolution..."
                      className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg bg-black border border-gold-500/30 text-xs text-white"
                    />
                    <button
                      onClick={() =>
                        runAction(
                          `/admin/reports/${fp.id}/resolve`,
                          { status: 'resolved', resolution: resolutions[fp.id] || '' },
                          'Report resolved'
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 text-black font-semibold text-xs"
                    >
                      Mark Resolved
                    </button>
                    <button
                      onClick={() =>
                        runAction(
                          `/admin/reports/${fp.id}/resolve`,
                          { status: 'dismissed', resolution: resolutions[fp.id] || '' },
                          'Report dismissed'
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-white/20 text-silver-300 text-xs"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: IMMUTABLE AUDIT LOG */}
      {subTab === 'audit' && user.role === 'admin' && (
        <div className="rounded-2xl bg-panel gold-border overflow-hidden">
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
            <span className="font-display text-sm font-bold text-gold-300">
              Append-Only Hash-Chained Audit Log
            </span>
            {auditData && (
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                  auditData.chainValid
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/40'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                {auditData.chainValid ? 'SHA-256 Chain Verified Intact' : 'Chain Mismatch'}
              </span>
            )}
          </div>
          <div className="max-h-[480px] overflow-y-auto divide-y divide-white/5 text-xs">
            {(auditData?.logs || []).map((l) => (
              <div key={l.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-gold-300 font-semibold">{l.action}</span>{' '}
                  <span className="text-silver-400">
                    by {l.actor} ({l.actor_role})
                  </span>
                  <div className="font-mono text-[11px] text-silver-500 mt-0.5">
                    {JSON.stringify(l.details)}
                  </div>
                </div>
                <div className="text-right font-mono text-[10px] text-silver-500">
                  <div>{new Date(l.created_at).toLocaleString()}</div>
                  <div>#{l.id} · {l.hash.slice(0, 12)}...</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Edit Student Modal */}
      {editingStudent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-student-title"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-panel gold-border-strong p-6 space-y-4">
            <h3 id="edit-student-title" className="font-display text-lg font-bold text-gold-300">
              Edit Student Details
            </h3>
            <input
              value={editingStudent.name}
              onChange={(e) => setEditingStudent({ ...editingStudent, name: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-sm text-white"
            />
            <input
              value={editingStudent.reg_no}
              onChange={(e) =>
                setEditingStudent({ ...editingStudent, reg_no: e.target.value.toUpperCase() })
              }
              className="w-full px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-sm font-mono text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={editingStudent.section}
                onChange={(e) =>
                  setEditingStudent({ ...editingStudent, section: e.target.value as SectionCode })
                }
                className="px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-sm text-white"
              >
                <option value="A">Section A</option>
                <option value="B">Section B</option>
              </select>
              <label className="flex items-center gap-2 text-xs text-silver-300 px-2">
                <input
                  type="checkbox"
                  checked={editingStudent.verified}
                  onChange={(e) => setEditingStudent({ ...editingStudent, verified: e.target.checked })}
                />
                Verified
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setEditingStudent(null)}
                className="px-4 py-2 rounded-lg border border-white/20 text-xs text-silver-300"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  await runAction(
                    `/admin/students/${editingStudent.id}`,
                    {
                      name: editingStudent.name,
                      reg_no: editingStudent.reg_no,
                      section: editingStudent.section,
                      verified: editingStudent.verified,
                    },
                    'Student updated',
                    'PUT'
                  );
                  setEditingStudent(null);
                }}
                className="px-4 py-2 rounded-lg bg-gold-500 text-black font-semibold text-xs inline-flex items-center gap-1"
              >
                <CheckCircle className="w-3.5 h-3.5" /> Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
};
