import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  Crown,
  GitBranch,
  Lock,
  Radio,
  Shield,
  Trophy,
  UserPlus,
  Users,
  Sparkles,
} from 'lucide-react';
import { api } from './api';
import { AdminDashboardView } from './components/AdminDashboardView';
import { BracketView } from './components/BracketView';
import { type CelebrationData } from './components/Celebration3D';
import { CountdownOverlay } from './components/CountdownOverlay';
import { InteractiveBoard } from './components/InteractiveBoard';
import { LeaderboardView } from './components/LeaderboardView';
import { LiveMatchesView } from './components/LiveMatchesView';
import { PlayersView } from './components/PlayersView';
import { RegistrationView } from './components/RegistrationView';
import { TeamChampionshipView } from './components/TeamChampionshipView';
import type { AuthUser, LeaderboardResponse, MatchSummary, TournamentStats } from './types';

const ChessHero3D = lazy(() =>
  import('./components/ChessHero3D').then((m) => ({ default: m.ChessHero3D }))
);
const Celebration3D = lazy(() =>
  import('./components/Celebration3D').then((m) => ({ default: m.Celebration3D }))
);

type TabKey =
  | 'enter'
  | 'players'
  | 'live'
  | 'bracket'
  | 'leaderboard'
  | 'team'
  | 'admin'
  | 'match'
  | 'team-match';

const NAV_BUTTONS: Array<{
  key: TabKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'enter', label: 'Enter Tournament', icon: UserPlus },
  { key: 'players', label: 'View Players', icon: Users },
  { key: 'live', label: 'Live Matches', icon: Radio },
  { key: 'bracket', label: 'Tournament Bracket', icon: GitBranch },
  { key: 'leaderboard', label: 'Leaderboard', icon: Trophy },
  { key: 'team', label: 'Team Championship', icon: Shield },
  { key: 'admin', label: 'Admin Login', icon: Lock },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('enter');
  const [selectedMatchId, setSelectedMatchId] = useState<number | null>(null);
  const [selectedTeamMatchId, setSelectedTeamMatchId] = useState<number | null>(null);
  const [liveMatchesList, setLiveMatchesList] = useState<MatchSummary[]>([]);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [stats, setStats] = useState<TournamentStats | null>(null);
  const [celebration, setCelebration] = useState<CelebrationData | null>(null);
  const [toast, setToast] = useState<{ msg: string; isError: boolean } | null>(null);

  const [user, setUser] = useState<AuthUser | null>(() => {
    try {
      const raw = sessionStorage.getItem('mca_chess_user');
      return raw ? (JSON.parse(raw) as AuthUser) : null;
    } catch {
      return null;
    }
  });

  const mainRef = useRef<HTMLElement>(null);
  const celebratedIndivRef = useRef<number | null>(null);
  const celebratedTeamRef = useRef<string | null>(null);
  const activeTabRef = useRef<TabKey>(activeTab);
  activeTabRef.current = activeTab;

  function showToast(msg: string, isError = false) {
    setToast({ msg, isError });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4200);
  }

  function triggerTeamCelebration(s: TournamentStats) {
    if (!s.team_winner_section) return;
    setCelebration({
      mode: 'team',
      headline: 'TEAM CHAMPIONSHIP WINNERS 2026',
      winnerName: `Section ${s.team_winner_section} Team`,
      winningSection: 'MCA Department Team Championship',
      scoreText: `Section A ${s.team_a_score ?? 0} — ${s.team_b_score ?? 0} Section B`,
      runnerUpText: s.team_tiebreak_note || 'Official A vs B Team Championship Result',
    });
  }

  async function loadStatsAndCelebrations() {
    try {
      const s = await api<TournamentStats>('/stats');
      setStats(s);

      if (s.champion_id && celebratedIndivRef.current !== s.champion_id) {
        celebratedIndivRef.current = s.champion_id;
        const lb = await api<LeaderboardResponse>('/leaderboard');
        if (lb.champion) {
          setCelebration({
            mode: 'individual',
            headline: 'MCA CHESS CHAMPION 2026',
            winnerName: lb.champion.name,
            winningSection: `Section ${lb.champion.section} · ${lb.champion.reg_no}`,
            runnerUpText: lb.runnerUp
              ? `Runner-Up: ${lb.runnerUp.name} (Section ${lb.runnerUp.section})`
              : 'Individual Knockout Championship Winner',
          });
        }
      }

      if (s.team_status === 'complete' && s.team_winner_section) {
        const key = `${s.team_winner_section}-${s.team_a_score}-${s.team_b_score}`;
        if (celebratedTeamRef.current !== key) {
          celebratedTeamRef.current = key;
          if (!s.champion_id) {
            triggerTeamCelebration(s);
          }
        }
      }
    } catch {
      // ignore initial transient errors
    }
  }

  useEffect(() => {
    loadStatsAndCelebrations();
  }, [refreshSignal]);

  // Keep live match switcher populated when viewing a match
  useEffect(() => {
    if (activeTab === 'match' || (stats && stats.live_matches > 0)) {
      api<{ matches: MatchSummary[] }>('/bracket')
        .then((res) => setLiveMatchesList(res.matches.filter((m) => m.status === 'live')))
        .catch(() => {});
    }
  }, [activeTab, refreshSignal, stats?.live_matches]);

  function navigate(tab: TabKey) {
    setActiveTab(tab);
    mainRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function openKnockoutMatch(id: number, spectatorOnly = false) {
    setSelectedMatchId(id);
    if (spectatorOnly) {
      sessionStorage.removeItem(`mca_code_knockout_${id}`);
    }
    navigate('match');
  }

  function openTeamMatch(id: number) {
    setSelectedTeamMatchId(id);
    navigate('team-match');
  }

  async function openLiveBoardsAfterCountdown(scope: string | null, matchIdsHint?: number[]) {
    try {
      await api<TournamentStats>('/stats');
      const br = await api<{ matches: MatchSummary[] }>('/bracket');
      const live = br.matches.filter((m) => m.status === 'live');
      setLiveMatchesList(live);
      setRefreshSignal((n) => n + 1);

      let targetId: number | null = null;
      if (scope && scope.startsWith('match:')) {
        const parsed = Number(scope.split(':')[1]);
        if (live.some((m) => m.id === parsed)) targetId = parsed;
      } else if (matchIdsHint && matchIdsHint.length > 0) {
        targetId = matchIdsHint[0];
      } else if (live.length > 0) {
        targetId = live[0].id;
      }

      if (targetId !== null) {
        openKnockoutMatch(targetId);
        showToast(
          live.length > 1
            ? `Tournament LIVE! ${live.length} boards are open — select your board above.`
            : 'Tournament LIVE! Chessboard opened — enter your match code to play.'
        );
      }
    } catch {
      setRefreshSignal((n) => n + 1);
    }
  }

  // Real-time debounced SSE stream for Spectator Mode & Countdown Launch
  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const es = new EventSource('/api/live');
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as { type?: string; matchIds?: number[] };
        if (msg.type === 'countdown_live') {
          if (activeTabRef.current !== 'match') {
            openLiveBoardsAfterCountdown(null, msg.matchIds);
          } else {
            setRefreshSignal((n) => n + 1);
          }
          return;
        }
      } catch {
        // non-JSON fallback
      }
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        setRefreshSignal((n) => n + 1);
      }, 120);
    };
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      es.close();
    };
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#050507] text-slate-100 flex flex-col">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-gold-500 focus:text-black focus:font-bold"
        >
          Skip to main content
        </a>

        {/* 3D Animated Hero */}
        <header className="relative h-[68vh] min-h-[470px] w-full overflow-hidden border-b border-gold-500/30">
          <Suspense
            fallback={
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(212,175,55,0.14),#050507_70%)]" />
            }
          >
            <ChessHero3D />
          </Suspense>
          <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-[#050507]" />

          <div className="relative z-10 h-full max-w-6xl mx-auto px-4 flex flex-col items-center justify-between py-8 text-center">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-black/70 gold-border text-xs uppercase tracking-[0.22em] text-gold-300 backdrop-blur-md">
              <Crown className="w-3.5 h-3.5" aria-hidden="true" />
              MCA Department · Official FIDE Knockout &amp; Team Arena
            </div>

            <div className="mt-auto space-y-3">
              <motion.h1
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.7 }}
                className="font-display text-3xl sm:text-5xl md:text-6xl font-extrabold gold-gradient-text tracking-wider drop-shadow-[0_4px_24px_rgba(212,175,55,0.35)]"
              >
                MCA GRAND CHESS CHAMPIONSHIP 2026
              </motion.h1>
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.2, duration: 0.7 }}
                className="text-base sm:text-xl text-silver-300 italic tracking-wide"
              >
                One Department. Two Sections. One Champion.
              </motion.p>

              {/* Primary Landing Action Buttons */}
              <motion.nav
                aria-label="Tournament Navigation"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.35 }}
                className="pt-4 flex flex-wrap items-center justify-center gap-2.5"
              >
                {NAV_BUTTONS.map((btn) => {
                  const Icon = btn.icon;
                  const isActive = activeTab === btn.key;
                  const label =
                    btn.key === 'admin' && user ? `Dashboard (${user.role})` : btn.label;
                  return (
                    <button
                      key={btn.key}
                      type="button"
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => navigate(btn.key)}
                      className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition backdrop-blur-md ${
                        isActive
                          ? 'bg-gradient-to-r from-gold-500 to-gold-400 text-black shadow-gold-lg'
                          : 'bg-black/75 text-gold-300 gold-border hover:bg-gold-500/20 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                      {label}
                    </button>
                  );
                })}

                {stats?.champion_id && (
                  <button
                    type="button"
                    onClick={() => {
                      celebratedIndivRef.current = null;
                      loadStatsAndCelebrations();
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-gold-500/20 border border-gold-400 text-gold-300 hover:bg-gold-500 hover:text-black transition"
                  >
                    <Sparkles className="w-4 h-4" aria-hidden="true" /> View Champion Trophy
                  </button>
                )}
              </motion.nav>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-8 focus:outline-none"
        >
          <AnimatePresence mode="wait">
            {activeTab === 'enter' && (
              <RegistrationView
                key="enter"
                stats={stats}
                refreshSignal={refreshSignal}
                onRegistered={() => setRefreshSignal((n) => n + 1)}
                onPlayerLogin={() => navigate('live')}
                onToast={showToast}
              />
            )}

            {activeTab === 'players' && (
              <PlayersView key="players" refreshSignal={refreshSignal} />
            )}

            {activeTab === 'live' && (
              <LiveMatchesView
                key="live"
                stats={stats}
                refreshSignal={refreshSignal}
                onSelectMatch={openKnockoutMatch}
              />
            )}

            {activeTab === 'bracket' && (
              <BracketView
                key="bracket"
                refreshSignal={refreshSignal}
                onSelectMatch={openKnockoutMatch}
              />
            )}

            {activeTab === 'leaderboard' && (
              <LeaderboardView key="leaderboard" refreshSignal={refreshSignal} />
            )}

            {activeTab === 'team' && (
              <TeamChampionshipView
                key="team"
                refreshSignal={refreshSignal}
                user={user}
                onSelectTeamMatch={openTeamMatch}
                onCelebrateTeam={() => stats && triggerTeamCelebration(stats)}
                onToast={showToast}
              />
            )}

            {activeTab === 'admin' && (
              <AdminDashboardView
                key="admin"
                user={user}
                stats={stats}
                refreshSignal={refreshSignal}
                onAuthChange={setUser}
                onDataChange={() => setRefreshSignal((n) => n + 1)}
                onOpenMatch={openKnockoutMatch}
                onToast={showToast}
              />
            )}

            {activeTab === 'match' && selectedMatchId !== null && (
              <div key={`match-wrap-${selectedMatchId}`} className="space-y-4">
                {liveMatchesList.length > 1 && (
                  <div className="rounded-xl bg-panel gold-border p-3 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-gold-300 mr-1">
                      Live Boards ({liveMatchesList.length}):
                    </span>
                    {liveMatchesList.map((lm) => (
                      <button
                        key={lm.id}
                        type="button"
                        onClick={() => setSelectedMatchId(lm.id)}
                        className={`px-3 py-1 rounded-lg text-xs font-mono transition ${
                          lm.id === selectedMatchId
                            ? 'bg-gold-500 text-black font-bold'
                            : 'bg-black/60 border border-gold-500/30 text-slate-200 hover:border-gold-400'
                        }`}
                      >
                        {lm.code}: {lm.wn} vs {lm.bn}
                      </button>
                    ))}
                  </div>
                )}
                <InteractiveBoard
                  key={`match-${selectedMatchId}`}
                  mode="knockout"
                  matchId={selectedMatchId}
                  refreshSignal={refreshSignal}
                  onBack={() => navigate('live')}
                  onToast={showToast}
                />
              </div>
            )}

            {activeTab === 'team-match' && selectedTeamMatchId !== null && (
              <InteractiveBoard
                key={`team-match-${selectedTeamMatchId}`}
                mode="team"
                matchId={selectedTeamMatchId}
                refreshSignal={refreshSignal}
                onBack={() => navigate('team')}
                onToast={showToast}
              />
            )}
          </AnimatePresence>
        </main>

        {/* Footer */}
        <footer className="border-t border-gold-500/20 py-5 px-4 text-center text-xs text-slate-400">
          MCA Grand Chess Championship 2026 · FIDE Laws of Chess · Cryptographic Server-Side Pairings &amp; Immutable Audit Log
        </footer>

        {/* Synchronized 10 -> 1 Reverse Countdown Overlay */}
        <CountdownOverlay
          targetAt={stats?.countdown_target_at || null}
          serverNow={stats?.server_now || Date.now()}
          scope={stats?.countdown_scope || null}
          user={user}
          onCountdownComplete={(scope) => openLiveBoardsAfterCountdown(scope)}
          onCancelled={() => setRefreshSignal((n) => n + 1)}
        />

        {/* 3D Winner Celebration Overlay */}
        <Suspense fallback={null}>
          <Celebration3D data={celebration} onClose={() => setCelebration(null)} />
        </Suspense>

        {/* Toast Notification */}
        <AnimatePresence>
          {toast && (
            <motion.div
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-xl border shadow-2xl text-sm font-medium ${
                toast.isError
                  ? 'bg-rose-950/95 border-rose-500 text-rose-100'
                  : 'bg-[#0e1017]/95 border-gold-400 text-gold-200 shadow-gold'
              }`}
            >
              {toast.msg}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
