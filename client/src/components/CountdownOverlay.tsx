import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Crown, Volume2, VolumeX, XCircle } from 'lucide-react';
import { api } from '../api';
import type { AuthUser } from '../types';

function playCountdownBeep(isFinal: boolean) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isFinal ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isFinal ? 880 : 520, ctx.currentTime);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(isFinal ? 0.16 : 0.08, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (isFinal ? 0.45 : 0.16));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + (isFinal ? 0.5 : 0.18));
  } catch {
    // ignore audio autoplay blocks
  }
}

export const CountdownOverlay: React.FC<{
  targetAt: string | null;
  serverNow: number;
  scope: string | null;
  user: AuthUser | null;
  onCountdownComplete: (scope: string | null) => void;
  onCancelled: () => void;
}> = ({ targetAt, serverNow, scope, user, onCountdownComplete, onCancelled }) => {
  const [remainingSec, setRemainingSec] = useState<number | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const completedRef = useRef<string | null>(null);
  const lastBeepRef = useRef<number | null>(null);

  useEffect(() => {
    if (!targetAt) {
      setRemainingSec(null);
      return;
    }

    const offsetMs = serverNow - Date.now();
    const targetMs = new Date(targetAt).getTime();

    const update = () => {
      const approxServerNow = Date.now() + offsetMs;
      const diffMs = targetMs - approxServerNow;
      if (diffMs <= 0) {
        setRemainingSec(0);
        if (completedRef.current !== targetAt) {
          completedRef.current = targetAt;
          if (soundOn) playCountdownBeep(true);
          onCountdownComplete(scope);
        }
        return;
      }
      const sec = Math.ceil(diffMs / 1000);
      setRemainingSec(sec);
      if (lastBeepRef.current !== sec) {
        lastBeepRef.current = sec;
        if (soundOn) playCountdownBeep(false);
      }
    };

    update();
    const timer = setInterval(update, 100);
    return () => clearInterval(timer);
  }, [targetAt, serverNow, scope, soundOn]);

  async function handleCancel() {
    try {
      await api('/admin/countdown/cancel', { method: 'POST' });
      onCancelled();
    } catch {
      // ignore
    }
  }

  const isVisible = Boolean(targetAt && remainingSec !== null);
  const displayValue = remainingSec === 0 ? 'GO!' : String(remainingSec ?? '');
  const progressPct = remainingSec !== null ? Math.min(100, (remainingSec / 10) * 100) : 0;

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="countdown-heading"
          aria-live="assertive"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="max-w-lg w-full rounded-3xl bg-[#090a10] gold-border-strong p-8 text-center space-y-6 relative">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setSoundOn((s) => !s)}
                aria-label={soundOn ? 'Mute countdown sound' : 'Enable countdown sound'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gold-500/40 text-gold-300 text-xs hover:bg-gold-500/15"
              >
                {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                {soundOn ? 'Sound On' : 'Muted'}
              </button>

              {user?.role === 'admin' && (
                <button
                  type="button"
                  onClick={handleCancel}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/50 text-rose-300 text-xs hover:bg-rose-500/15"
                >
                  <XCircle className="w-4 h-4" /> Cancel Start
                </button>
              )}
            </div>

            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-gold-500/15 border border-gold-500/40 text-gold-300 text-xs uppercase tracking-[0.2em]">
                <Crown className="w-3.5 h-3.5" />
                {scope?.startsWith('match:') ? 'Match Countdown' : 'Tournament Round Launch'}
              </div>
              <h2 id="countdown-heading" className="font-display text-xl sm:text-2xl font-bold text-white">
                Prepare at Your Boards
              </h2>
              <p className="text-xs text-silver-300">
                Chessboard arena will open automatically for all players and spectators when the countdown finishes.
              </p>
            </div>

            {/* Animated Reverse Counter 10 -> 1 */}
            <div className="relative w-48 h-48 mx-auto flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  stroke="rgba(212,175,55,0.18)"
                  strokeWidth="6"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  stroke="#d4af37"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={326.7}
                  strokeDashoffset={326.7 - (326.7 * progressPct) / 100}
                  style={{ transition: 'stroke-dashoffset 0.15s linear' }}
                />
              </svg>

              <AnimatePresence mode="popLayout">
                <motion.div
                  key={displayValue}
                  initial={{ scale: 1.5, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.6, opacity: 0 }}
                  transition={{ duration: 0.25 }}
                  className="absolute font-display text-6xl font-extrabold gold-gradient-text select-none"
                >
                  {displayValue}
                </motion.div>
              </AnimatePresence>
            </div>

            <p className="text-xs font-mono text-gold-300">
              10 → 1 Reverse Start · Clocks begin automatically at 0
            </p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
