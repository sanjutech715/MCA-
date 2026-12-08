import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Chess, Square } from 'chess.js';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Ban,
  Box,
  Camera,
  Clock,
  Download,
  Flag,
  Grid,
  Handshake,
  KeyRound,
  RotateCw,
  ShieldAlert,
  Eye,
  Swords,
  Tv,
} from 'lucide-react';
import { api, downloadText } from '../api';
import { ChessPieceSvg } from './ChessPiecesSvg';
import type { MatchDetail, SectionCode } from '../types';

const ChessBoard3D = lazy(() =>
  import('./ChessBoard3D').then((m) => ({ default: m.ChessBoard3D }))
);

interface InteractiveBoardProps {
  mode: 'knockout' | 'team';
  matchId: number;
  refreshSignal: number;
  spectatorLocked?: boolean;
  onBack: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}

interface TeamMatchDetail {
  id: number;
  board_no: number;
  is_tiebreak: boolean;
  match_code: string;
  white_section: SectionCode;
  status: 'scheduled' | 'live' | 'awaiting' | 'confirmed';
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
  proposed_result: string | null;
  result: string | null;
  reason: string | null;
  a_name: string;
  a_reg: string;
  b_name: string;
  b_reg: string;
  referee_name: string | null;
}

const PIECE_NAMES: Record<string, string> = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King',
};

function formatClock(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSec = Math.floor(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (clamped < 20000 && clamped > 0) {
    const tenths = Math.floor((clamped % 1000) / 100);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

export const InteractiveBoard: React.FC<InteractiveBoardProps> = ({
  mode,
  matchId,
  refreshSignal,
  spectatorLocked = false,
  onBack,
  onToast,
}) => {
  const [data, setData] = useState<MatchDetail | TeamMatchDetail | null>(null);
  const [fetchedAt, setFetchedAt] = useState<number>(Date.now());
  const [nowTick, setNowTick] = useState<number>(Date.now());
  const [selectedSq, setSelectedSq] = useState<Square | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{ from: Square; to: Square } | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [boardView, setBoardView] = useState<'3d' | '2d'>('3d');
  const [cameraPreset, setCameraPreset] = useState<'white' | 'black' | 'broadcast'>('white');

  const storageKey = `mca_code_${mode}_${matchId}`;
  const [matchCode, setMatchCode] = useState<string>(() => sessionStorage.getItem(storageKey) || '');
  const [codeInput, setCodeInput] = useState<string>(() => sessionStorage.getItem(storageKey) || '');

  const [appealOpen, setAppealOpen] = useState(false);
  const [appealReg, setAppealReg] = useState('');
  const [appealText, setAppealText] = useState('');

  async function loadMatch() {
    try {
      const endpoint = mode === 'knockout' ? `/match/${matchId}` : `/team/match/${matchId}`;
      const res = await api<MatchDetail | TeamMatchDetail>(endpoint);
      setData(res);
      setFetchedAt(Date.now());
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Failed to load match', true);
    }
  }

  useEffect(() => {
    loadMatch();
  }, [mode, matchId, refreshSignal]);

  // Only tick clock interval when the match is actually live (Efficiency)
  useEffect(() => {
    if (data?.status !== 'live') return;
    const t = setInterval(() => setNowTick(Date.now()), 150);
    return () => clearInterval(t);
  }, [data?.status]);

  // Escape key closes open dialogs (Accessibility)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingPromo) setPendingPromo(null);
        if (appealOpen) setAppealOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingPromo, appealOpen]);

  const chess = useMemo(() => {
    if (!data) return new Chess();
    try {
      return new Chess(data.fen);
    } catch {
      return new Chess();
    }
  }, [data?.fen]);

  const legalTargets = useMemo(() => {
    if (!selectedSq) return new Map<string, boolean>();
    const moves = chess.moves({ square: selectedSq, verbose: true });
    const map = new Map<string, boolean>();
    for (const m of moves) {
      map.set(m.to, Boolean(m.captured));
    }
    return map;
  }, [chess, selectedSq]);

  const lastMoveInfo = useMemo(() => {
    if (!data || !data.san.length) return null;
    const replay = new Chess();
    let last: { from: string; to: string; san: string } | null = null;
    for (const s of data.san) {
      try {
        const mv = replay.move(s);
        if (mv) last = { from: mv.from, to: mv.to, san: mv.san };
      } catch {
        break;
      }
    }
    return last;
  }, [data?.san]);

  if (!data) {
    return (
      <div className="rounded-2xl bg-panel gold-border p-10 text-center text-slate-300">
        Loading chessboard arena...
      </div>
    );
  }

  const isLive = data.status === 'live';
  const elapsedSinceLastMove =
    isLive && data.last_ts
      ? Math.max(0, data.now + (nowTick - fetchedAt) - new Date(data.last_ts).getTime())
      : 0;
  const whiteTurn = chess.turn() === 'w';
  const whiteRemaining = data.white_ms - (whiteTurn ? elapsedSinceLastMove : 0);
  const blackRemaining = data.black_ms - (!whiteTurn ? elapsedSinceLastMove : 0);

  const whitePlayer =
    mode === 'knockout'
      ? {
          name: (data as MatchDetail).wn,
          reg: (data as MatchDetail).wr,
          sec: (data as MatchDetail).ws,
        }
      : (data as TeamMatchDetail).white_section === 'A'
      ? { name: (data as TeamMatchDetail).a_name, reg: (data as TeamMatchDetail).a_reg, sec: 'A' as SectionCode }
      : { name: (data as TeamMatchDetail).b_name, reg: (data as TeamMatchDetail).b_reg, sec: 'B' as SectionCode };

  const blackPlayer =
    mode === 'knockout'
      ? {
          name: (data as MatchDetail).bn || 'BYE',
          reg: (data as MatchDetail).br || '-',
          sec: (data as MatchDetail).bs || 'B',
        }
      : (data as TeamMatchDetail).white_section === 'A'
      ? { name: (data as TeamMatchDetail).b_name, reg: (data as TeamMatchDetail).b_reg, sec: 'B' as SectionCode }
      : { name: (data as TeamMatchDetail).a_name, reg: (data as TeamMatchDetail).a_reg, sec: 'A' as SectionCode };

  const matchTitle =
    mode === 'knockout'
      ? `${(data as MatchDetail).code} · ${(data as MatchDetail).round_label}`
      : `${(data as TeamMatchDetail).match_code} · ${
          (data as TeamMatchDetail).is_tiebreak
            ? 'Team Tiebreak Blitz'
            : `Team Board ${(data as TeamMatchDetail).board_no}`
        }`;

  const stageLabel =
    mode === 'knockout'
      ? (data as MatchDetail).stage === 0
        ? '10 min Standard (0 inc)'
        : (data as MatchDetail).stage === 1
        ? '5 min Rapid Tiebreak'
        : 'Armageddon Tiebreak (5m vs 4m)'
      : (data as TeamMatchDetail).is_tiebreak
      ? '5 min Blitz Tiebreak'
      : 'Team Championship Board';

  async function submitMove(from: Square, to: Square, promotion?: string) {
    if (!matchCode) {
      onToast('Enter your secret player match code to make a move (Spectators are view-only)', true);
      return;
    }
    try {
      const endpoint =
        mode === 'knockout' ? `/matches/${matchId}/move` : `/team/matches/${matchId}/move`;
      await api(endpoint, {
        method: 'POST',
        headers: { 'x-code': matchCode },
        body: { from, to, promotion: promotion || 'q' },
      });
      setSelectedSq(null);
      setPendingPromo(null);
      await loadMatch();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Move rejected', true);
      setSelectedSq(null);
      setPendingPromo(null);
    }
  }

  function handleSquareClick(sq: Square) {
    if (!isLive || spectatorLocked) return;
    const piece = chess.get(sq);

    if (selectedSq) {
      if (selectedSq === sq) {
        setSelectedSq(null);
        return;
      }
      if (legalTargets.has(sq)) {
        const moving = chess.get(selectedSq);
        const isPromoRank =
          moving?.type === 'p' &&
          ((moving.color === 'w' && sq[1] === '8') || (moving.color === 'b' && sq[1] === '1'));
        if (isPromoRank) {
          setPendingPromo({ from: selectedSq, to: sq });
        } else {
          submitMove(selectedSq, sq);
        }
        return;
      }
    }

    if (piece && piece.color === chess.turn()) {
      setSelectedSq(sq);
    } else {
      setSelectedSq(null);
    }
  }

  async function handleClaimDraw() {
    if (!matchCode) {
      onToast('Enter your secret player match code first', true);
      return;
    }
    try {
      await api(`/matches/${matchId}/draw-claim`, {
        method: 'POST',
        headers: { 'x-code': matchCode },
      });
      onToast('Draw claimed — awaiting referee confirmation');
      await loadMatch();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Draw claim failed', true);
    }
  }

  async function handleResign() {
    if (!matchCode) {
      onToast('Enter your secret player match code first', true);
      return;
    }
    if (!window.confirm('Confirm resignation from this match?')) return;
    try {
      const endpoint =
        mode === 'knockout' ? `/matches/${matchId}/resign` : `/team/matches/${matchId}/resign`;
      await api(endpoint, {
        method: 'POST',
        headers: { 'x-code': matchCode },
      });
      onToast('Resignation submitted — awaiting referee confirmation');
      await loadMatch();
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Resignation failed', true);
    }
  }

  async function handleAppealSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/appeals', {
        method: 'POST',
        body: {
          match_code: mode === 'knockout' ? (data as MatchDetail).code : (data as TeamMatchDetail).match_code,
          reg_no: appealReg,
          details: appealText,
        },
      });
      onToast('Dispute / appeal logged for admin review');
      setAppealOpen(false);
      setAppealText('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Appeal failed', true);
    }
  }

  const board = chess.board();
  const displayRows = flipped ? [...board].reverse() : board;

  const movePairs: Array<{ no: number; w: string; b?: string }> = [];
  for (let i = 0; i < data.san.length; i += 2) {
    movePairs.push({ no: i / 2 + 1, w: data.san[i], b: data.san[i + 1] });
  }

  const TopPlayerBar = flipped ? whitePlayer : blackPlayer;
  const TopRemaining = flipped ? whiteRemaining : blackRemaining;
  const TopActive = isLive && (flipped ? whiteTurn : !whiteTurn);

  const BottomPlayerBar = flipped ? blackPlayer : whitePlayer;
  const BottomRemaining = flipped ? blackRemaining : whiteRemaining;
  const BottomActive = isLive && (flipped ? !whiteTurn : whiteTurn);

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-panel gold-border p-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gold-500/40 text-gold-300 text-sm hover:bg-gold-500/15"
          >
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
          <div>
            <h2 className="font-display text-lg font-bold text-gold-300">
              {matchTitle} <span className="text-xs font-mono text-slate-400">(#{data.id})</span>
            </h2>
            <p className="text-xs text-slate-300">
              {stageLabel} · Referee: {data.referee_name || 'Pending Assignment'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider ${
              data.status === 'live'
                ? 'bg-red-500/20 text-red-200 border border-red-500/40'
                : data.status === 'awaiting'
                ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                : data.status === 'confirmed'
                ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                : 'bg-slate-800 text-slate-200 border border-slate-600'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${data.status === 'live' ? 'bg-red-400 animate-ping' : 'bg-current'}`} />
            {data.status}
            {data.proposed_result ? ` (${data.proposed_result})` : ''}
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gold-500/10 border border-gold-500/30 text-gold-300 text-xs">
            {spectatorLocked ? (
              <>
                <Ban className="w-3.5 h-3.5 text-rose-400" /> Eliminated · Spectator Broadcast Only
              </>
            ) : matchCode ? (
              <>
                <Swords className="w-3.5 h-3.5" /> Player Code Active
              </>
            ) : (
              <>
                <Tv className="w-3.5 h-3.5 text-red-400" /> Live Broadcast Spectator
              </>
            )}
          </span>

          <div className="inline-flex rounded-lg border border-gold-500/40 overflow-hidden text-xs">
            <button
              type="button"
              onClick={() => setBoardView('3d')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold ${
                boardView === '3d' ? 'bg-gold-500 text-black' : 'bg-black text-slate-300 hover:text-white'
              }`}
            >
              <Box className="w-3.5 h-3.5" /> 3D Arena
            </button>
            <button
              type="button"
              onClick={() => setBoardView('2d')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold ${
                boardView === '2d' ? 'bg-gold-500 text-black' : 'bg-black text-slate-300 hover:text-white'
              }`}
            >
              <Grid className="w-3.5 h-3.5" /> 2D Classic
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !flipped;
              setFlipped(next);
              setCameraPreset(next ? 'black' : 'white');
            }}
            className="p-2 rounded-lg border border-gold-500/40 text-slate-300 hover:text-gold-300 hover:bg-gold-500/10"
            title="Flip board"
            aria-label="Flip chessboard orientation"
          >
            <RotateCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Arena Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Chessboard Column */}
        <div className="lg:col-span-7 flex flex-col items-center space-y-3">
          {/* Top Player Card + Clock */}
          <div
            className={`w-full max-w-[520px] flex items-center justify-between px-4 py-3 rounded-xl border transition ${
              TopActive ? 'bg-gold-500/10 border-gold-400 shadow-gold' : 'bg-panel border-white/10'
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                aria-hidden="true"
                className={`w-3.5 h-3.5 rounded-full border ${
                  flipped ? 'bg-[#f8edd0] border-gold-500' : 'bg-[#1b1d24] border-gold-500'
                }`}
              />
              <div>
                <div className="font-semibold text-white flex items-center gap-2">
                  {TopPlayerBar.name}
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                      TopPlayerBar.sec === 'A' ? 'bg-silver-400 text-black' : 'bg-gold-500 text-black'
                    }`}
                  >
                    Sec {TopPlayerBar.sec}
                  </span>
                </div>
                <div className="text-xs text-slate-400 font-mono">{TopPlayerBar.reg}</div>
              </div>
            </div>
            <div
              aria-label={`${TopPlayerBar.name} clock ${formatClock(TopRemaining)}`}
              className={`font-mono text-xl font-bold px-3 py-1 rounded-lg flex items-center gap-1.5 ${
                TopActive ? 'bg-gold-500 text-black' : 'bg-black/60 text-slate-300'
              }`}
            >
              <Clock className="w-4 h-4" />
              {formatClock(TopRemaining)}
            </div>
          </div>

          {/* 3D / 2D Chessboard */}
          {boardView === '3d' ? (
            <div className="w-full max-w-[560px] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-gold-300 font-semibold">
                  <Camera className="w-3.5 h-3.5" /> Camera:
                </span>
                <div className="flex gap-1.5">
                  {(
                    [
                      ['white', 'White View'],
                      ['black', 'Black View'],
                      ['broadcast', 'Live Broadcast Angle'],
                    ] as const
                  ).map(([preset, label]) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCameraPreset(preset)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                        cameraPreset === preset
                          ? 'bg-gold-500 text-black border-gold-400 font-bold'
                          : 'bg-black/60 border-gold-500/30 text-slate-300 hover:border-gold-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="relative">
                <Suspense
                  fallback={
                    <div className="w-full aspect-square rounded-2xl gold-border bg-panel flex items-center justify-center text-sm text-gold-300">
                      Loading 3D Chess Arena...
                    </div>
                  }
                >
                  <ChessBoard3D
                    chess={chess}
                    selectedSq={selectedSq}
                    legalTargets={legalTargets}
                    lastMove={lastMoveInfo}
                    moveSeq={data.san.length}
                    inCheck={data.inCheck}
                    cameraPreset={cameraPreset}
                    onSquareClick={handleSquareClick}
                  />
                </Suspense>

                {pendingPromo && (
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="promo-title"
                    className="absolute inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center rounded-2xl z-20"
                  >
                    <div className="bg-panel gold-border-strong rounded-xl p-5 text-center">
                      <p id="promo-title" className="font-display text-sm text-gold-300 mb-3">
                        Promote Pawn To
                      </p>
                      <div className="flex gap-3">
                        {(['q', 'r', 'b', 'n'] as const).map((promo) => (
                          <button
                            key={promo}
                            type="button"
                            aria-label={`Promote to ${PIECE_NAMES[promo]}`}
                            onClick={() => submitMove(pendingPromo.from, pendingPromo.to, promo)}
                            className="w-14 h-14 rounded-xl bg-black/70 border border-gold-500/50 hover:bg-gold-500/20 flex items-center justify-center"
                          >
                            <ChessPieceSvg type={promo} color={chess.turn()} className="w-10 h-10" />
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setPendingPromo(null)}
                        className="mt-3 text-xs text-slate-300 hover:text-white"
                      >
                        Cancel (Esc)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
          <motion.div
            initial={{ scale: 0.96, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.35 }}
            role="grid"
            aria-label="Chessboard"
            className="relative w-full max-w-[520px] aspect-square rounded-xl p-1.5 bg-gradient-to-br from-gold-400 via-gold-600 to-gold-700 shadow-gold-lg"
          >
            <div className="grid grid-cols-8 grid-rows-8 w-full h-full rounded-lg overflow-hidden bg-black">
              {displayRows.map((rowArr, rIdx) => {
                const actualRankIdx = flipped ? 7 - rIdx : rIdx;
                const displayCols = flipped ? [...rowArr].reverse() : rowArr;
                return displayCols.map((piece, cIdx) => {
                  const actualFileIdx = flipped ? 7 - cIdx : cIdx;
                  const sq = `${FILES[actualFileIdx]}${8 - actualRankIdx}` as Square;
                  const isDark = (actualRankIdx + actualFileIdx) % 2 === 1;
                  const isSel = selectedSq === sq;
                  const isLegal = legalTargets.has(sq);
                  const isCapture = legalTargets.get(sq) === true;
                  const isLastFrom = lastMoveInfo?.from === sq;
                  const isLastTo = lastMoveInfo?.to === sq;
                  const isKingInCheck =
                    data.inCheck && piece?.type === 'k' && piece.color === chess.turn();

                  const pieceDesc = piece
                    ? `${piece.color === 'w' ? 'White' : 'Black'} ${PIECE_NAMES[piece.type]}`
                    : 'empty';
                  const ariaLabel = `${sq}, ${pieceDesc}${isLegal ? ', legal destination' : ''}`;

                  return (
                    <button
                      key={sq}
                      type="button"
                      onClick={() => handleSquareClick(sq)}
                      aria-label={ariaLabel}
                      aria-pressed={isSel}
                      className={`relative flex items-center justify-center select-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                        isDark ? 'bg-[#3d2d18]' : 'bg-[#e7d6b3]'
                      } ${isLastFrom || isLastTo ? 'ring-2 ring-inset ring-amber-400/75' : ''} ${
                        isSel ? 'ring-4 ring-inset ring-emerald-400' : ''
                      } ${isKingInCheck ? 'bg-red-600/85 animate-pulse' : ''}`}
                    >
                      {cIdx === 0 && (
                        <span
                          aria-hidden="true"
                          className={`absolute top-0.5 left-1 text-[9px] font-bold ${
                            isDark ? 'text-[#e7d6b3]/75' : 'text-[#3d2d18]/75'
                          }`}
                        >
                          {8 - actualRankIdx}
                        </span>
                      )}
                      {rIdx === 7 && (
                        <span
                          aria-hidden="true"
                          className={`absolute bottom-0.5 right-1 text-[9px] font-bold ${
                            isDark ? 'text-[#e7d6b3]/75' : 'text-[#3d2d18]/75'
                          }`}
                        >
                          {FILES[actualFileIdx]}
                        </span>
                      )}

                      <AnimatePresence mode="popLayout">
                        {piece && (
                          <motion.div
                            key={`${sq}-${piece.color}-${piece.type}-${isLastTo ? data.san.length : 0}`}
                            initial={
                              isLastTo
                                ? { scale: 1.28, y: -8, opacity: 0.7 }
                                : { scale: 0.92, opacity: 0.95 }
                            }
                            animate={{ scale: 1, y: 0, opacity: 1 }}
                            transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                            className="w-full h-full flex items-center justify-center pointer-events-none"
                          >
                            <ChessPieceSvg type={piece.type} color={piece.color} />
                          </motion.div>
                        )}
                      </AnimatePresence>

                      {isLegal && !isCapture && (
                        <motion.span
                          initial={{ scale: 0.5, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          className="absolute w-3.5 h-3.5 rounded-full bg-gold-500/80 pointer-events-none shadow"
                        />
                      )}
                      {isLegal && isCapture && (
                        <motion.span
                          initial={{ scale: 0.7, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          className="absolute inset-1 rounded-full border-4 border-gold-400/90 pointer-events-none"
                        />
                      )}
                    </button>
                  );
                });
              })}
            </div>

            {/* Pawn Promotion Dialog */}
            {pendingPromo && (
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="promo-title"
                className="absolute inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center rounded-xl z-20"
              >
                <div className="bg-panel gold-border-strong rounded-xl p-5 text-center">
                  <p id="promo-title" className="font-display text-sm text-gold-300 mb-3">
                    Promote Pawn To
                  </p>
                  <div className="flex gap-3">
                    {(['q', 'r', 'b', 'n'] as const).map((promo) => (
                      <button
                        key={promo}
                        type="button"
                        aria-label={`Promote to ${PIECE_NAMES[promo]}`}
                        onClick={() => submitMove(pendingPromo.from, pendingPromo.to, promo)}
                        className="w-14 h-14 rounded-xl bg-black/70 border border-gold-500/50 hover:bg-gold-500/20 flex items-center justify-center"
                      >
                        <ChessPieceSvg type={promo} color={chess.turn()} className="w-10 h-10" />
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingPromo(null)}
                    className="mt-3 text-xs text-slate-300 hover:text-white"
                  >
                    Cancel (Esc)
                  </button>
                </div>
              </div>
            )}
          </motion.div>
          )}

          {/* Bottom Player Card + Clock */}
          <div
            className={`w-full max-w-[520px] flex items-center justify-between px-4 py-3 rounded-xl border transition ${
              BottomActive ? 'bg-gold-500/10 border-gold-400 shadow-gold' : 'bg-panel border-white/10'
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                aria-hidden="true"
                className={`w-3.5 h-3.5 rounded-full border ${
                  flipped ? 'bg-[#1b1d24] border-gold-500' : 'bg-[#f8edd0] border-gold-500'
                }`}
              />
              <div>
                <div className="font-semibold text-white flex items-center gap-2">
                  {BottomPlayerBar.name}
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                      BottomPlayerBar.sec === 'A' ? 'bg-silver-400 text-black' : 'bg-gold-500 text-black'
                    }`}
                  >
                    Sec {BottomPlayerBar.sec}
                  </span>
                </div>
                <div className="text-xs text-slate-400 font-mono">{BottomPlayerBar.reg}</div>
              </div>
            </div>
            <div
              aria-label={`${BottomPlayerBar.name} clock ${formatClock(BottomRemaining)}`}
              className={`font-mono text-xl font-bold px-3 py-1 rounded-lg flex items-center gap-1.5 ${
                BottomActive ? 'bg-gold-500 text-black' : 'bg-black/60 text-slate-300'
              }`}
            >
              <Clock className="w-4 h-4" />
              {formatClock(BottomRemaining)}
            </div>
          </div>
        </div>

        {/* Side Panel: Controls, Move History, PGN, Fair Play Appeal */}
        <div className="lg:col-span-5 space-y-4">
          {/* Live Broadcast Ticker */}
          <div className="rounded-xl bg-gradient-to-r from-red-950/40 via-panel to-panel border border-red-500/35 px-4 py-2.5 flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-2 text-red-200 font-semibold">
              <span className="w-2 h-2 rounded-full bg-red-400 animate-ping" />
              LIVE BROADCAST FEED
            </span>
            <span className="font-mono text-gold-300">
              {lastMoveInfo ? `Last Move: ${lastMoveInfo.san}` : 'Waiting for opening move'}
            </span>
          </div>

          <div className="rounded-2xl bg-panel gold-border p-4 space-y-3">
            <div className="flex items-center gap-2 text-gold-300 font-semibold text-sm">
              <KeyRound className="w-4 h-4" />
              {spectatorLocked ? 'Eliminated — Spectator Mode Only' : 'Player Match Authentication'}
            </div>
            {spectatorLocked ? (
              <div className="rounded-xl bg-rose-950/35 border border-rose-500/40 p-3 text-xs text-rose-100">
                You are eliminated from the tournament. Rematches are not allowed — you may watch other players play live in Spectator Broadcast Mode.
              </div>
            ) : (
              <>
                <p className="text-xs text-slate-300">
                  Spectators can watch live with no code. Players enter their secret match code issued by the referee to submit moves or resign.
                </p>
                <div className="flex gap-2">
                  <label htmlFor="player-match-code" className="sr-only">
                    Secret player match code
                  </label>
                  <input
                    id="player-match-code"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                    placeholder="Enter secret match code"
                    className="flex-1 px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-sm font-mono text-white focus:outline-none focus:border-gold-400"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = codeInput.trim().toUpperCase();
                      sessionStorage.setItem(storageKey, trimmed);
                      setMatchCode(trimmed);
                      onToast(trimmed ? 'Player match code saved for this board' : 'Switched to Spectator mode');
                    }}
                    className="px-4 py-2 rounded-lg bg-gold-500 text-black font-semibold text-sm hover:bg-gold-400"
                  >
                    Apply
                  </button>
                </div>
              </>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              {!spectatorLocked && isLive && mode === 'knockout' && data.canClaimDraw && (
                <button
                  type="button"
                  onClick={handleClaimDraw}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/50 text-cyan-200 text-xs hover:bg-cyan-500/15"
                >
                  <Handshake className="w-3.5 h-3.5" /> Claim FIDE Draw
                </button>
              )}
              {!spectatorLocked && isLive && (
                <button
                  type="button"
                  onClick={handleResign}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-500/50 text-red-200 text-xs hover:bg-red-500/15"
                >
                  <Flag className="w-3.5 h-3.5" /> Resign
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  downloadText(
                    `${mode === 'knockout' ? (data as MatchDetail).code : (data as TeamMatchDetail).match_code}.pgn`,
                    data.pgn || '*'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gold-500/40 text-gold-300 text-xs hover:bg-gold-500/15"
              >
                <Download className="w-3.5 h-3.5" /> Export PGN
              </button>
              <button
                type="button"
                onClick={() => setAppealOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 text-amber-200 text-xs hover:bg-amber-500/15"
              >
                <ShieldAlert className="w-3.5 h-3.5" /> File Dispute / Appeal
              </button>
            </div>
          </div>

          {(data.proposed_result || data.reason) && (
            <div role="status" className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-3 text-sm text-amber-200">
              <strong>Result Status:</strong> {data.proposed_result || 'Pending'}{' '}
              {data.reason ? `— ${data.reason}` : ''}
              {data.status === 'awaiting' && (
                <span className="block text-xs text-amber-200/80 mt-1">
                  Awaiting official referee confirmation. Draws trigger a 5-minute rapid tiebreak.
                </span>
              )}
            </div>
          )}

          {/* Move History */}
          <div className="rounded-2xl bg-panel gold-border p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-sm font-bold text-gold-300">Official Move List</h3>
              <span className="text-xs text-slate-300">
                {data.san.length} ply · {chess.turn() === 'w' ? 'White to move' : 'Black to move'}
              </span>
            </div>
            {movePairs.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">No moves played yet.</p>
            ) : (
              <div className="max-h-64 overflow-y-auto pr-1 space-y-1 font-mono text-xs">
                {movePairs.map((pair) => (
                  <div
                    key={pair.no}
                    className="grid grid-cols-12 px-2 py-1 rounded bg-black/40 border border-white/5"
                  >
                    <span className="col-span-2 text-slate-400">{pair.no}.</span>
                    <span className="col-span-5 text-white">{pair.w}</span>
                    <span className="col-span-5 text-gold-300">{pair.b || ''}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Appeal Modal */}
      {appealOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="appeal-modal-title"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleAppealSubmit}
            className="w-full max-w-md rounded-2xl bg-panel gold-border-strong p-6 space-y-4"
          >
            <h3 id="appeal-modal-title" className="font-display text-lg font-bold text-gold-300">
              Submit Fair-Play Dispute / Appeal
            </h3>
            <p className="text-xs text-slate-300">
              All appeals are reviewed by human tournament arbiters and logged in the immutable audit trail.
            </p>
            <div>
              <label htmlFor="appeal-reg" className="block text-xs text-slate-300 mb-1">
                Register Number
              </label>
              <input
                id="appeal-reg"
                required
                value={appealReg}
                onChange={(e) => setAppealReg(e.target.value)}
                placeholder="Your Register Number (e.g. MCA26A01)"
                className="w-full px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-sm text-white"
              />
            </div>
            <div>
              <label htmlFor="appeal-details" className="block text-xs text-slate-300 mb-1">
                Dispute / Appeal Details
              </label>
              <textarea
                id="appeal-details"
                required
                minLength={5}
                rows={4}
                value={appealText}
                onChange={(e) => setAppealText(e.target.value)}
                placeholder="Describe the dispute, clock issue, or fair-play concern..."
                className="w-full px-3 py-2 rounded-lg bg-black border border-gold-500/40 text-sm text-white"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAppealOpen(false)}
                className="px-4 py-2 rounded-lg border border-white/20 text-sm text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-gold-500 text-black font-semibold text-sm hover:bg-gold-400"
              >
                Submit Appeal
              </button>
            </div>
          </form>
        </div>
      )}
    </motion.div>
  );
};
