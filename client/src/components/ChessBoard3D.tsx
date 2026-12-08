import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { Chess, Square } from 'chess.js';
import * as THREE from 'three';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

function squareToWorld(sq: string): [number, number] {
  const fileIdx = FILES.indexOf(sq[0]);
  const rankIdx = Number(sq[1]) - 1; // 0 for rank 1 (White), 7 for rank 8 (Black)
  return [fileIdx - 3.5, 3.5 - rankIdx];
}

function makeLathe(pts: [number, number][], segs = 28) {
  return new THREE.LatheGeometry(
    pts.map(([x, y]) => new THREE.Vector2(x, y)),
    segs
  );
}

function useSharedGeometries() {
  return useMemo(() => {
    const pawn = makeLathe([
      [0, 0],
      [0.3, 0],
      [0.3, 0.08],
      [0.22, 0.14],
      [0.14, 0.42],
      [0.2, 0.48],
      [0.12, 0.54],
      [0.16, 0.68],
      [0, 0.75],
    ]);
    const rook = makeLathe([
      [0, 0],
      [0.33, 0],
      [0.33, 0.09],
      [0.25, 0.16],
      [0.2, 0.62],
      [0.27, 0.72],
      [0.27, 0.88],
      [0.18, 0.88],
      [0.18, 0.8],
      [0, 0.8],
    ]);
    const bishop = makeLathe([
      [0, 0],
      [0.32, 0],
      [0.32, 0.09],
      [0.22, 0.16],
      [0.14, 0.58],
      [0.22, 0.66],
      [0.12, 0.74],
      [0.18, 0.96],
      [0.06, 1.12],
      [0, 1.18],
    ]);
    const queen = makeLathe([
      [0, 0],
      [0.35, 0],
      [0.35, 0.1],
      [0.25, 0.18],
      [0.16, 0.72],
      [0.26, 0.84],
      [0.17, 0.92],
      [0.26, 1.16],
      [0.12, 1.24],
      [0, 1.3],
    ]);
    const king = makeLathe([
      [0, 0],
      [0.37, 0],
      [0.37, 0.1],
      [0.26, 0.19],
      [0.17, 0.78],
      [0.27, 0.9],
      [0.18, 0.98],
      [0.24, 1.24],
      [0.15, 1.32],
      [0, 1.34],
    ]);
    const knightBase = makeLathe([
      [0, 0],
      [0.33, 0],
      [0.33, 0.09],
      [0.24, 0.16],
      [0.2, 0.28],
      [0, 0.3],
    ]);
    return { pawn, rook, bishop, queen, king, knightBase };
  }, []);
}

interface PieceMeshProps {
  sq: Square;
  type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
  color: 'w' | 'b';
  isSelected: boolean;
  animFrom: string | null;
  moveSeq: number;
  geoms: ReturnType<typeof useSharedGeometries>;
  onSelect: (sq: Square) => void;
}

const PieceMesh3D: React.FC<PieceMeshProps> = ({
  sq,
  type,
  color,
  isSelected,
  animFrom,
  moveSeq,
  geoms,
  onSelect,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const [targetX, targetZ] = squareToWorld(sq);
  const animRef = useRef<{ fromX: number; fromZ: number; progress: number; seq: number }>({
    fromX: targetX,
    fromZ: targetZ,
    progress: 1,
    seq: moveSeq,
  });

  useEffect(() => {
    if (animFrom && animRef.current.seq !== moveSeq) {
      const [fx, fz] = squareToWorld(animFrom);
      animRef.current = { fromX: fx, fromZ: fz, progress: 0, seq: moveSeq };
    } else {
      animRef.current.seq = moveSeq;
    }
  }, [animFrom, moveSeq, targetX, targetZ]);

  useFrame(({ clock }, delta) => {
    if (!groupRef.current) return;
    const anim = animRef.current;
    if (anim.progress < 1) {
      anim.progress = Math.min(1, anim.progress + delta * 2.5);
      const t = 1 - Math.pow(1 - anim.progress, 3); // easeOutCubic
      const x = THREE.MathUtils.lerp(anim.fromX, targetX, t);
      const z = THREE.MathUtils.lerp(anim.fromZ, targetZ, t);
      const y = Math.sin(anim.progress * Math.PI) * 0.65;
      groupRef.current.position.set(x, y, z);
    } else {
      const hoverY = isSelected ? 0.24 + Math.sin(clock.getElapsedTime() * 4.5) * 0.04 : 0.04;
      groupRef.current.position.set(targetX, hoverY, targetZ);
    }
  });

  const mainColor = color === 'w' ? '#f5e4b3' : '#1e212b';
  const accentColor = color === 'w' ? '#b88f28' : '#d4af37';

  return (
    <group
      ref={groupRef}
      position={[targetX, 0.04, targetZ]}
      rotation={[0, color === 'w' ? 0 : Math.PI, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(sq);
      }}
    >
      {type === 'n' ? (
        <>
          <mesh geometry={geoms.knightBase} castShadow>
            <meshStandardMaterial color={mainColor} metalness={0.62} roughness={0.25} />
          </mesh>
          <mesh position={[0, 0.52, 0.03]} rotation={[-0.25, 0, 0]} castShadow>
            <boxGeometry args={[0.24, 0.52, 0.28]} />
            <meshStandardMaterial color={mainColor} metalness={0.62} roughness={0.25} />
          </mesh>
          <mesh position={[0, 0.78, -0.1]} rotation={[0.45, 0, 0]} castShadow>
            <boxGeometry args={[0.2, 0.22, 0.34]} />
            <meshStandardMaterial color={mainColor} metalness={0.62} roughness={0.25} />
          </mesh>
          <mesh position={[0, 0.9, 0.05]}>
            <coneGeometry args={[0.08, 0.16, 4]} />
            <meshStandardMaterial color={accentColor} metalness={0.85} roughness={0.2} />
          </mesh>
        </>
      ) : (
        <mesh
          geometry={
            type === 'p'
              ? geoms.pawn
              : type === 'r'
              ? geoms.rook
              : type === 'b'
              ? geoms.bishop
              : type === 'q'
              ? geoms.queen
              : geoms.king
          }
          castShadow
        >
          <meshStandardMaterial color={mainColor} metalness={0.62} roughness={0.24} />
        </mesh>
      )}

      {type === 'k' && (
        <group position={[0, 1.46, 0]}>
          <mesh>
            <boxGeometry args={[0.08, 0.24, 0.08]} />
            <meshStandardMaterial color={accentColor} metalness={0.9} roughness={0.16} />
          </mesh>
          <mesh position={[0, 0.03, 0]}>
            <boxGeometry args={[0.22, 0.07, 0.08]} />
            <meshStandardMaterial color={accentColor} metalness={0.9} roughness={0.16} />
          </mesh>
        </group>
      )}

      {type === 'q' && (
        <mesh position={[0, 1.34, 0]}>
          <sphereGeometry args={[0.075, 16, 16]} />
          <meshStandardMaterial color={accentColor} metalness={0.9} roughness={0.16} />
        </mesh>
      )}

      {/* Subtle gold trim ring on Black pieces for crisp visibility */}
      {color === 'b' && (
        <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.28, 0.34, 24]} />
          <meshBasicMaterial color="#d4af37" transparent opacity={0.45} side={THREE.DoubleSide} />
        </mesh>
      )}
    </group>
  );
};

function CameraController({
  preset,
  controlsRef,
}: {
  preset: 'white' | 'black' | 'broadcast';
  controlsRef: React.RefObject<any>;
}) {
  const { camera } = useThree();
  const targetPos = useMemo(() => {
    if (preset === 'black') return new THREE.Vector3(0, 7.6, -8.2);
    if (preset === 'broadcast') return new THREE.Vector3(6.2, 6.8, 6.2);
    return new THREE.Vector3(0, 7.6, 8.2);
  }, [preset]);

  useEffect(() => {
    camera.position.copy(targetPos);
    camera.lookAt(0, 0, 0);
    controlsRef.current?.update();
  }, [preset, camera, targetPos, controlsRef]);

  return null;
}

export interface ChessBoard3DProps {
  chess: Chess;
  selectedSq: Square | null;
  legalTargets: Map<string, boolean>;
  lastMove: { from: string; to: string } | null;
  moveSeq: number;
  inCheck: boolean;
  cameraPreset: 'white' | 'black' | 'broadcast';
  onSquareClick: (sq: Square) => void;
}

export const ChessBoard3D: React.FC<ChessBoard3DProps> = ({
  chess,
  selectedSq,
  legalTargets,
  lastMove,
  moveSeq,
  inCheck,
  cameraPreset,
  onSquareClick,
}) => {
  const geoms = useSharedGeometries();
  const controlsRef = useRef<any>(null);
  const board = chess.board();

  const pieces = useMemo(() => {
    const out: Array<{ sq: Square; type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k'; color: 'w' | 'b' }> = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (p) {
          const sq = `${FILES[c]}${8 - r}` as Square;
          out.push({ sq, type: p.type, color: p.color });
        }
      }
    }
    return out;
  }, [board]);

  const squares = useMemo(() => {
    const out: Array<{ sq: Square; x: number; z: number; isDark: boolean }> = [];
    for (let rank = 1; rank <= 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const sq = `${FILES[file]}${rank}` as Square;
        const [x, z] = squareToWorld(sq);
        const isDark = (rank + file) % 2 === 1;
        out.push({ sq, x, z, isDark });
      }
    }
    return out;
  }, []);

  return (
    <div className="w-full max-w-[560px] aspect-square rounded-2xl overflow-hidden gold-border-strong bg-[#07080c] relative">
      <Canvas shadows dpr={[1, 2]} camera={{ position: [0, 7.6, 8.2], fov: 42 }}>
        <color attach="background" args={['#07080c']} />
        <ambientLight intensity={0.65} />
        <directionalLight position={[5, 11, 6]} intensity={1.7} color="#fff2ce" castShadow />
        <pointLight position={[-6, 6, -5]} intensity={45} color="#d4af37" />

        <CameraController preset={cameraPreset} controlsRef={controlsRef} />
        <OrbitControls
          ref={controlsRef}
          enablePan={false}
          minDistance={6.2}
          maxDistance={15}
          maxPolarAngle={Math.PI / 2.25}
          enableDamping
          dampingFactor={0.08}
        />

        {/* Golden Outer Board Frame */}
        <mesh position={[0, -0.18, 0]} receiveShadow>
          <boxGeometry args={[8.75, 0.28, 8.75]} />
          <meshStandardMaterial color="#8f6d19" metalness={0.85} roughness={0.28} />
        </mesh>
        <mesh position={[0, -0.09, 0]} receiveShadow>
          <boxGeometry args={[8.25, 0.14, 8.25]} />
          <meshStandardMaterial color="#0b0c10" metalness={0.4} roughness={0.55} />
        </mesh>

        {/* 64 Clickable Squares */}
        {squares.map(({ sq, x, z, isDark }) => {
          const isSel = selectedSq === sq;
          const isLegal = legalTargets.has(sq);
          const isCapture = legalTargets.get(sq) === true;
          const isLast = lastMove && (lastMove.from === sq || lastMove.to === sq);
          const pieceAt = chess.get(sq);
          const isKingCheck = inCheck && pieceAt?.type === 'k' && pieceAt.color === chess.turn();

          const tileColor = isKingCheck
            ? '#991b1b'
            : isSel
            ? '#166534'
            : isLast
            ? isDark
              ? '#5c461d'
              : '#e2ca78'
            : isDark
            ? '#211c16'
            : '#d9c592';

          return (
            <group key={sq} position={[x, 0, z]}>
              <mesh
                position={[0, -0.01, 0]}
                receiveShadow
                onClick={(e) => {
                  e.stopPropagation();
                  onSquareClick(sq);
                }}
              >
                <boxGeometry args={[0.97, 0.08, 0.97]} />
                <meshStandardMaterial color={tileColor} metalness={0.25} roughness={0.48} />
              </mesh>

              {isLegal && (
                <mesh position={[0, 0.045, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[isCapture ? 0.34 : 0.14, isCapture ? 0.44 : 0.24, 24]} />
                  <meshBasicMaterial
                    color={isCapture ? '#f59e0b' : '#22c55e'}
                    transparent
                    opacity={0.9}
                    side={THREE.DoubleSide}
                  />
                </mesh>
              )}
            </group>
          );
        })}

        {/* 3D Animated Pieces */}
        {pieces.map((p) => (
          <PieceMesh3D
            key={`${p.sq}-${p.color}-${p.type}`}
            sq={p.sq}
            type={p.type}
            color={p.color}
            isSelected={selectedSq === p.sq}
            animFrom={lastMove && lastMove.to === p.sq ? lastMove.from : null}
            moveSeq={moveSeq}
            geoms={geoms}
            onSelect={onSquareClick}
          />
        ))}
      </Canvas>

      <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between pointer-events-none text-[10px] text-silver-300/80">
        <span>Drag to orbit 3D arena · Scroll to zoom</span>
        <span className="font-mono text-gold-300">3D LIVE ENGINE</span>
      </div>
    </div>
  );
};
