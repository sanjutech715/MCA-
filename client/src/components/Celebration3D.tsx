import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { motion, AnimatePresence } from 'framer-motion';
import { Trophy, Volume2, VolumeX, X, Sparkles } from 'lucide-react';
import * as THREE from 'three';

function TrophyMesh() {
  const ref = useRef<THREE.Group>(null);
  const cupProfile = useMemo(() => {
    const pts: [number, number][] = [
      [0, 0],
      [0.85, 0],
      [0.85, 0.16],
      [0.55, 0.3],
      [0.25, 0.55],
      [0.2, 1.05],
      [0.35, 1.25],
      [0.88, 1.95],
      [0.95, 2.45],
      [0.72, 2.45],
      [0.65, 1.95],
      [0.22, 1.38],
      [0, 1.38],
    ];
    return pts.map(([x, y]) => new THREE.Vector2(x, y));
  }, []);

  useFrame(({ clock }) => {
    if (ref.current) {
      ref.current.rotation.y = clock.getElapsedTime() * 0.9;
      ref.current.position.y = -1.1 + Math.sin(clock.getElapsedTime() * 1.8) * 0.1;
    }
  });

  return (
    <group ref={ref}>
      <mesh>
        <latheGeometry args={[cupProfile, 48]} />
        <meshStandardMaterial color="#e0bc44" metalness={0.95} roughness={0.14} />
      </mesh>
      {/* Crown finial on trophy */}
      <mesh position={[0, 2.68, 0]}>
        <octahedronGeometry args={[0.25, 0]} />
        <meshStandardMaterial color="#fff1b8" metalness={0.95} roughness={0.1} />
      </mesh>
      <mesh position={[-0.95, 2.05, 0]} rotation={[0, 0, Math.PI / 4]}>
        <torusGeometry args={[0.28, 0.055, 12, 24, Math.PI]} />
        <meshStandardMaterial color="#d4af37" metalness={0.92} roughness={0.2} />
      </mesh>
      <mesh position={[0.95, 2.05, 0]} rotation={[0, 0, -Math.PI / 4]}>
        <torusGeometry args={[0.28, 0.055, 12, 24, Math.PI]} />
        <meshStandardMaterial color="#d4af37" metalness={0.92} roughness={0.2} />
      </mesh>
    </group>
  );
}

function CelebrationParticles() {
  const ref = useRef<THREE.Points>(null);
  const positions = useMemo(() => {
    const arr = new Float32Array(600 * 3);
    for (let i = 0; i < 600; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 14;
      arr[i * 3 + 1] = (Math.random() - 0.5) * 10;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 8;
    }
    return arr;
  }, []);

  useFrame(({ clock }) => {
    if (ref.current) {
      ref.current.rotation.y = clock.getElapsedTime() * 0.25;
      const posAttr = ref.current.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) + 0.02;
        if (y > 5) y = -5;
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }
  });

  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={600} array={positions} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial color="#f5df86" size={0.08} transparent opacity={0.9} />
    </points>
  );
}

function playVictoryFanfare() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.14);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + idx * 0.14 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.14);
      osc.stop(ctx.currentTime + idx * 0.14 + 0.7);
    });
  } catch {
    // Ignore autoplay restriction errors
  }
}

export interface CelebrationData {
  mode: 'individual' | 'team';
  headline: string;
  winnerName: string;
  winningSection: string;
  runnerUpText: string;
  scoreText?: string;
}

export const Celebration3D: React.FC<{
  data: CelebrationData | null;
  onClose: () => void;
}> = ({ data, onClose }) => {
  const [soundEnabled, setSoundEnabled] = useState(true);

  useEffect(() => {
    if (data && soundEnabled) {
      playVictoryFanfare();
    }
  }, [data, soundEnabled]);

  useEffect(() => {
    if (!data) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [data, onClose]);

  return (
    <AnimatePresence>
      {data && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="celebration-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-4"
        >
          <div className="absolute inset-0 pointer-events-none">
            <Canvas camera={{ position: [0, 0.8, 6.2], fov: 45 }}>
              <ambientLight intensity={0.6} />
              <pointLight position={[3, 5, 4]} intensity={70} color="#fff2be" />
              <pointLight position={[-4, 2, 3]} intensity={40} color="#d4af37" />
              <CelebrationParticles />
              <TrophyMesh />
            </Canvas>
          </div>

          <motion.div
            initial={{ scale: 0.88, y: 24 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.9, opacity: 0 }}
            className="relative z-10 max-w-2xl w-full rounded-2xl bg-[#090a0f]/85 gold-border-strong p-6 sm:p-10 text-center backdrop-blur-lg"
          >
            <div className="flex justify-between items-center mb-4">
              <button
                onClick={() => {
                  const next = !soundEnabled;
                  setSoundEnabled(next);
                  if (next) playVictoryFanfare();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-gold-500/40 text-gold-300 hover:bg-gold-500/15"
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                {soundEnabled ? 'Victory Sound On' : 'Muted'}
              </button>
              <button
                onClick={onClose}
                className="p-2 rounded-lg border border-gold-500/40 text-slate-300 hover:bg-gold-500/20 hover:text-white"
                aria-label="Close celebration"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-gold-500/15 border border-gold-500/40 text-gold-300 text-xs uppercase tracking-[0.2em] mb-3">
              <Sparkles className="w-3.5 h-3.5" />
              Official Championship Result
            </div>

            <h2
              id="celebration-title"
              className="font-display text-2xl sm:text-4xl font-extrabold gold-gradient-text tracking-wider mb-3"
            >
              {data.headline}
            </h2>

            <div className="my-5 flex flex-col items-center">
              <div className="w-16 h-16 rounded-full bg-gold-500/20 border-2 border-gold-400 flex items-center justify-center shadow-gold-lg mb-3">
                <Trophy className="w-8 h-8 text-gold-300" />
              </div>
              <p className="text-3xl sm:text-4xl font-bold text-white tracking-tight">
                {data.winnerName}
              </p>
              <span className="mt-2 inline-block px-4 py-1 rounded-full bg-gold-500 text-black font-bold text-xs tracking-widest uppercase">
                {data.winningSection}
              </span>
            </div>

            {data.scoreText && (
              <p className="text-lg font-mono text-gold-300 mb-2">{data.scoreText}</p>
            )}
            <p className="text-silver-400 text-sm sm:text-base">{data.runnerUpText}</p>

            <div className="mt-7 flex justify-center gap-3">
              <button
                onClick={playVictoryFanfare}
                className="px-4 py-2 rounded-lg border border-gold-500/50 text-gold-300 text-sm hover:bg-gold-500/15"
              >
                Replay Fanfare
              </button>
              <button
                onClick={onClose}
                className="px-6 py-2 rounded-lg bg-gold-500 text-black font-semibold text-sm hover:bg-gold-400 transition"
              >
                Return to Championship
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
