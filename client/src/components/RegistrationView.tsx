import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, ShieldAlert, UserPlus, Users, Award, XCircle, Shuffle, Clock, LogIn } from 'lucide-react';
import { api } from '../api';
import type { SectionCode, Student, TournamentStats } from '../types';

export const RegistrationView: React.FC<{
  stats: TournamentStats | null;
  refreshSignal: number;
  onRegistered: () => void;
  onPlayerLogin: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ stats, refreshSignal, onRegistered, onPlayerLogin, onToast }) => {
  const [name, setName] = useState('');
  const [regNo, setRegNo] = useState('');
  const [section, setSection] = useState<SectionCode>('A');
  const [department, setDepartment] = useState('MCA');
  const [photoUrl, setPhotoUrl] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [students, setStudents] = useState<Student[]>([]);
  const [loginName, setLoginName] = useState(() => sessionStorage.getItem('mca_player_name') || '');
  const [loginRegNo, setLoginRegNo] = useState(() => sessionStorage.getItem('mca_my_reg') || '');
  const [loginError, setLoginError] = useState('');
  const [loginSubmitting, setLoginSubmitting] = useState(false);

  useEffect(() => {
    api<Student[]>('/students')
      .then(setStudents)
      .catch(() => {});
  }, [refreshSignal]);

  function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 400 * 1024) {
      onToast('Photo must be under 400 KB or provide an image URL', true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPhotoUrl(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!accepted) {
      onToast('You must accept the Fair-Play Policy to register', true);
      return;
    }

    setSubmitting(true);
    try {
      await api('/students', {
        method: 'POST',
        body: {
          name,
          reg_no: regNo,
          section,
          department,
          photo_url: photoUrl || null,
          accepted,
        },
      });
      sessionStorage.setItem('mca_player_name', name.trim());
      sessionStorage.setItem('mca_my_reg', regNo.trim().toUpperCase());
      onToast('Registration successful! Added to Section ' + section + ' Waiting Match Queue.');
      setName('');
      setRegNo('');
      setPhotoUrl('');
      setAccepted(false);
      onRegistered();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Registration failed', true);
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePlayerLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError('');
    setLoginSubmitting(true);
    try {
      const result = await api<{ student: { name: string; reg_no: string } }>('/player/login', {
        method: 'POST',
        body: {
          name: loginName.trim(),
          reg_no: loginRegNo.trim().toUpperCase(),
        },
      });
      sessionStorage.setItem('mca_player_name', result.student.name);
      sessionStorage.setItem('mca_my_reg', result.student.reg_no);
      onToast(`Welcome back, ${result.student.name}`);
      onPlayerLogin();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Player login failed';
      setLoginError(message);
      onToast(message, true);
    } finally {
      setLoginSubmitting(false);
    }
  }

  const statCards = [
    { label: 'Total Registered', value: stats?.total ?? 0, icon: Users, accent: 'text-gold-300' },
    { label: 'A Section', value: stats?.a_count ?? 0, icon: Award, accent: 'text-silver-300' },
    { label: 'B Section', value: stats?.b_count ?? 0, icon: Award, accent: 'text-gold-400' },
    { label: 'Eligible Participants', value: stats?.eligible ?? 0, icon: CheckCircle2, accent: 'text-emerald-400' },
    { label: 'Qualified / Active', value: stats?.qualified ?? 0, icon: CheckCircle2, accent: 'text-cyan-300' },
    { label: 'Eliminated', value: stats?.eliminated ?? 0, icon: XCircle, accent: 'text-rose-400' },
  ];

  const waitingA = students.filter((s) => s.section === 'A' && s.participant_status !== 'eliminated');
  const waitingB = students.filter((s) => s.section === 'B' && s.participant_status !== 'eliminated');

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      {/* Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {statCards.map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="rounded-xl bg-panel gold-border p-4">
              <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
                <span>{c.label}</span>
                <Icon className={`w-4 h-4 ${c.accent}`} aria-hidden="true" />
              </div>
              <div className={`text-2xl font-display font-bold ${c.accent}`}>{c.value}</div>
            </div>
          );
        })}
      </div>

      {/* Tournament Config Summary */}
      <div className="rounded-xl bg-panel gold-border px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            Status:{' '}
            <strong className="text-gold-300 uppercase">{stats?.status || 'setup'}</strong>
          </span>
          <span>
            Registration:{' '}
            <strong className={stats?.reg_status === 'open' ? 'text-emerald-400' : 'text-rose-400'}>
              {stats?.reg_status?.toUpperCase() || 'OPEN'}
            </strong>
          </span>
          <span>
            Participant Cap: <strong className="text-white">{stats?.participant_cap ?? 125}</strong>
          </span>
          <span>
            Time Control:{' '}
            <strong className="text-white">{Math.round((stats?.time_ms ?? 600000) / 60000)} min + 0s</strong>
          </span>
        </div>
        <span className="text-xs text-slate-300">
          FIDE Laws · Single Elimination + Section A vs B Team Championship
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Fair Play Policy */}
        <div className="lg:col-span-5 rounded-2xl bg-panel gold-border p-6 space-y-4">
          <div className="flex items-center gap-2 text-gold-300">
            <ShieldAlert className="w-5 h-5" aria-hidden="true" />
            <h3 className="font-display text-lg font-bold">Official Fair-Play Policy</h3>
          </div>
          <ul className="space-y-2.5 text-sm text-slate-300 list-disc pl-5">
            <li>No mobile phones, smart watches, or electronic devices during over-the-board play.</li>
            <li>No chess engines, tablebases, or external assistance of any kind.</li>
            <li>No communication with spectators during an active match.</li>
            <li>Every match is overseen by an assigned referee; all results require referee confirmation.</li>
            <li>Eliminated players cannot play rematches — they may watch active matches in Live Spectator Mode.</li>
            <li>Suspected violations are investigated by human arbiters — never decided automatically by an algorithm.</li>
            <li>Students have the right to file a formal dispute or appeal for any match decision.</li>
          </ul>
        </div>

        {/* Registration Form */}
        <div className="lg:col-span-7 rounded-2xl bg-panel gold-border p-6">
          <div className="flex items-center gap-2 text-gold-300 mb-4">
            <UserPlus className="w-5 h-5" aria-hidden="true" />
            <h3 className="font-display text-lg font-bold">Student Tournament Registration</h3>
          </div>

          <form onSubmit={handlePlayerLogin} className="mb-5 rounded-xl border border-gold-500/30 bg-black/40 p-4 space-y-3">
            <div className="flex items-center gap-2 text-gold-300">
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <h4 className="text-sm font-bold">Already registered? Player Login</h4>
            </div>
            <p className="text-xs text-slate-300">
              Sign in with the same full name and register number you used when you registered. This works even when registration is closed.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="player-login-name" className="block text-xs text-slate-300 mb-1">Full name</label>
                <input
                  id="player-login-name"
                  required
                  autoComplete="name"
                  value={loginName}
                  onChange={(e) => setLoginName(e.target.value)}
                  placeholder="Your registered name"
                  className="w-full px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-sm text-white focus:outline-none focus:border-gold-400"
                />
              </div>
              <div>
                <label htmlFor="player-login-reg" className="block text-xs text-slate-300 mb-1">Register number</label>
                <input
                  id="player-login-reg"
                  required
                  autoComplete="username"
                  value={loginRegNo}
                  onChange={(e) => setLoginRegNo(e.target.value.toUpperCase())}
                  placeholder="Your register number"
                  className="w-full px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-sm font-mono text-white focus:outline-none focus:border-gold-400"
                />
              </div>
            </div>
            {loginError && <p role="alert" className="text-xs text-rose-300">{loginError}</p>}
            <button
              type="submit"
              disabled={loginSubmitting}
              className="px-4 py-2 rounded-lg bg-gold-500 text-black font-bold text-sm hover:bg-gold-400 disabled:opacity-50"
            >
              {loginSubmitting ? 'Signing in...' : 'Login to Player Page'}
            </button>
          </form>

          {stats?.reg_status !== 'open' ? (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 p-5 text-sm text-rose-200">
              Registration is currently closed by the tournament administrator. You may still spectate live matches, view the bracket, and follow the leaderboard.
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-name" className="block text-xs text-slate-300 mb-1">Full Name *</label>
                  <input
                    id="reg-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Arjun Kumar"
                    className="w-full px-3 py-2.5 rounded-lg bg-black border border-gold-500/40 text-sm text-white focus:outline-none focus:border-gold-400"
                  />
                </div>
                <div>
                  <label htmlFor="reg-number" className="block text-xs text-slate-300 mb-1">Unique Register Number *</label>
                  <input
                    id="reg-number"
                    required
                    value={regNo}
                    onChange={(e) => setRegNo(e.target.value.toUpperCase())}
                    placeholder="e.g. MCA26A01"
                    className="w-full px-3 py-2.5 rounded-lg bg-black border border-gold-500/40 text-sm font-mono text-white focus:outline-none focus:border-gold-400"
                  />
                </div>
                <div>
                  <label htmlFor="reg-section" className="block text-xs text-slate-300 mb-1">Section *</label>
                  <select
                    id="reg-section"
                    value={section}
                    onChange={(e) => setSection(e.target.value as SectionCode)}
                    className="w-full px-3 py-2.5 rounded-lg bg-black border border-gold-500/40 text-sm text-white focus:outline-none focus:border-gold-400"
                  >
                    <option value="A">Section A</option>
                    <option value="B">Section B</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="reg-dept" className="block text-xs text-slate-300 mb-1">Department</label>
                  <input
                    id="reg-dept"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg bg-black border border-gold-500/40 text-sm text-white focus:outline-none focus:border-gold-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-photo-url" className="block text-xs text-slate-300 mb-1">Profile Photo URL (Optional)</label>
                  <input
                    id="reg-photo-url"
                    value={photoUrl}
                    onChange={(e) => setPhotoUrl(e.target.value)}
                    placeholder="https://... or upload below"
                    className="w-full px-3 py-2.5 rounded-lg bg-black border border-gold-500/40 text-sm text-white focus:outline-none focus:border-gold-400"
                  />
                </div>
                <div>
                  <label htmlFor="reg-photo-file" className="block text-xs text-slate-300 mb-1">Or Upload Photo (Optional, &lt;400KB)</label>
                  <input
                    id="reg-photo-file"
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="w-full text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-gold-500/20 file:text-gold-300 hover:file:bg-gold-500/30"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-sm text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(e) => setAccepted(e.target.checked)}
                  className="mt-1 accent-[#d4af37]"
                />
                <span>
                  I have read and agree to abide by the <strong className="text-gold-300">MCA Fair-Play Policy</strong> and official FIDE Laws of Chess.
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-gradient-to-r from-gold-500 to-gold-400 text-black font-bold text-sm hover:brightness-110 transition disabled:opacity-50 shadow-gold"
              >
                {submitting ? 'Submitting...' : 'Submit Tournament Registration'}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Waiting Match Lobby: Section A vs Section B Shuffle Queue */}
      <div className="rounded-2xl bg-panel gold-border p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-gold-300 flex items-center gap-2">
              <Shuffle className="w-5 h-5" aria-hidden="true" />
              Waiting Match Room — Section A vs Section B Shuffle Queue
            </h3>
            <p className="text-xs text-slate-300">
              1 player from Section A is cryptographically shuffled against 1 player from Section B for Round 1.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/60 border border-gold-500/35 text-xs text-gold-300">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            {waitingA.length} Section A · {waitingB.length} Section B Waiting
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl bg-black/50 border border-silver-400/30 p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-silver-300">
              Section A Waiting Lobby ({waitingA.length})
            </div>
            {waitingA.length === 0 ? (
              <p className="text-xs text-slate-400 py-3">No Section A players waiting yet.</p>
            ) : (
              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                {waitingA.map((s, idx) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-panel/80 border border-white/5 text-xs"
                  >
                    <span className="text-white font-medium">
                      {idx + 1}. {s.name}
                    </span>
                    <span className="font-mono text-slate-300">
                      {s.reg_no} ·{' '}
                      <span className={s.verified ? 'text-emerald-400' : 'text-amber-300'}>
                        {s.verified ? 'Ready' : 'Pending'}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-black/50 border border-gold-500/30 p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-gold-300">
              Section B Waiting Lobby ({waitingB.length})
            </div>
            {waitingB.length === 0 ? (
              <p className="text-xs text-slate-400 py-3">No Section B players waiting yet.</p>
            ) : (
              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                {waitingB.map((s, idx) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-panel/80 border border-white/5 text-xs"
                  >
                    <span className="text-white font-medium">
                      {idx + 1}. {s.name}
                    </span>
                    <span className="font-mono text-slate-300">
                      {s.reg_no} ·{' '}
                      <span className={s.verified ? 'text-emerald-400' : 'text-amber-300'}>
                        {s.verified ? 'Ready' : 'Pending'}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
};
