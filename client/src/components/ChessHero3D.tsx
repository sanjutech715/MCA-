import React, { Component, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';

class WebGLErrorBoundary extends Component<{ children: React.ReactNode }, { hasError: boolean }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_center,rgba(212,175,55,0.16),#050507_70%)]">
          <div className="text-7xl select-none drop-shadow-[0_0_24px_rgba(212,175,55,0.6)]">♔</div>
        </div>
      );
    }
    return this.props.children;
  }
}

function createKingProfile() {
  const pts: [number, number][] = [
    [0, 0],
    [0.95, 0],
    [0.95, 0.16],
    [0.74, 0.28],
    [0.72, 0.44],
    [0.52, 0.62],
    [0.38, 1.35],
    [0.44, 1.56],
    [0.64, 1.66],
    [0.64, 1.82],
    [0.42, 1.94],
    [0.56, 2.38],
    [0.34, 2.56],
    [0, 2.58],
  ];
  return pts.map(([x, y]) => new THREE.Vector2(x, y));
}

function createQueenProfile() {
  const pts: [number, number][] = [
    [0, 0],
    [0.82, 0],
    [0.82, 0.14],
    [0.62, 0.26],
    [0.45, 0.56],
    [0.32, 1.25],
    [0.52, 1.48],
    [0.52, 1.62],
    [0.35, 1.72],
    [0.56, 2.15],
    [0.24, 2.26],
    [0, 2.32],
  ];
  return pts.map(([x, y]) => new THREE.Vector2(x, y));
}

function usePrefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function KingPiece({ position = [0, 0, 0] as [number, number, number], scale = 1, reduced = false }) {
  const groupRef = useRef<THREE.Group>(null);
  const profile = useMemo(() => createKingProfile(), []);

  useFrame(({ clock }) => {
    if (groupRef.current && !reduced) {
      groupRef.current.rotation.y = clock.getElapsedTime() * 0.55;
      groupRef.current.position.y = position[1] + Math.sin(clock.getElapsedTime() * 1.4) * 0.08;
    }
  });

  return (
    <group ref={groupRef} position={position} scale={scale}>
      <mesh castShadow receiveShadow>
        <latheGeometry args={[profile, 48]} />
        <meshStandardMaterial color="#d4af37" metalness={0.92} roughness={0.18} />
      </mesh>
      {/* Crown Cross */}
      <mesh position={[0, 2.94, 0]}>
        <boxGeometry args={[0.16, 0.62, 0.16]} />
        <meshStandardMaterial color="#f5df86" metalness={0.95} roughness={0.15} />
      </mesh>
      <mesh position={[0, 3.0, 0]}>
        <boxGeometry args={[0.5, 0.15, 0.16]} />
        <meshStandardMaterial color="#f5df86" metalness={0.95} roughness={0.15} />
      </mesh>
      {/* Glowing Base Ring */}
      <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.98, 1.12, 48]} />
        <meshBasicMaterial color="#d4af37" transparent opacity={0.55} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function QueenPiece({
  position,
  color,
  speed = -0.65,
  scale = 0.72,
}: {
  position: [number, number, number];
  color: string;
  speed?: number;
  scale?: number;
}) {
  const ref = useRef<THREE.Group>(null);
  const profile = useMemo(() => createQueenProfile(), []);

  useFrame(({ clock }) => {
    if (ref.current) {
      ref.current.rotation.y = clock.getElapsedTime() * speed;
      ref.current.position.y = position[1] + Math.cos(clock.getElapsedTime() * 1.3 + position[0]) * 0.07;
    }
  });

  const coronetBalls = useMemo(() => {
    const arr: [number, number, number][] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      arr.push([Math.cos(a) * 0.44, 2.24, Math.sin(a) * 0.44]);
    }
    return arr;
  }, []);

  return (
    <group ref={ref} position={position} scale={scale}>
      <mesh castShadow>
        <latheGeometry args={[profile, 40]} />
        <meshStandardMaterial color={color} metalness={0.9} roughness={0.22} />
      </mesh>
      <mesh position={[0, 2.45, 0]}>
        <sphereGeometry args={[0.16, 20, 20]} />
        <meshStandardMaterial color="#f5df86" metalness={0.94} roughness={0.16} />
      </mesh>
      {coronetBalls.map((pos, idx) => (
        <mesh key={idx} position={pos}>
          <sphereGeometry args={[0.075, 14, 14]} />
          <meshStandardMaterial color={color} metalness={0.92} roughness={0.2} />
        </mesh>
      ))}
    </group>
  );
}

function AnimatedBoardFloor() {
  const groupRef = useRef<THREE.Group>(null);

  const squares = useMemo(() => {
    const items: Array<{ x: number; z: number; light: boolean }> = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        items.push({
          x: (c - 3.5) * 0.72,
          z: (r - 3.5) * 0.72,
          light: (r + c) % 2 === 0,
        });
      }
    }
    return items;
  }, []);

  useFrame(({ clock }) => {
    if (groupRef.current) {
      groupRef.current.rotation.y = Math.sin(clock.getElapsedTime() * 0.2) * 0.24;
    }
  });

  return (
    <group ref={groupRef} position={[0, -1.65, 0]}>
      {/* Outer Gold Trim Frame */}
      <mesh position={[0, -0.06, 0]}>
        <boxGeometry args={[6.15, 0.14, 6.15]} />
        <meshStandardMaterial color="#b38d22" metalness={0.9} roughness={0.28} />
      </mesh>
      <mesh position={[0, -0.02, 0]}>
        <boxGeometry args={[5.85, 0.12, 5.85]} />
        <meshStandardMaterial color="#0b0c10" metalness={0.5} roughness={0.5} />
      </mesh>
      {squares.map((sq, idx) => (
        <mesh key={idx} position={[sq.x, 0.05, sq.z]}>
          <boxGeometry args={[0.69, 0.04, 0.69]} />
          <meshStandardMaterial
            color={sq.light ? '#c9b06b' : '#12141c'}
            metalness={sq.light ? 0.65 : 0.4}
            roughness={sq.light ? 0.3 : 0.6}
          />
        </mesh>
      ))}
    </group>
  );
}

function GoldParticles() {
  const ref = useRef<THREE.Points>(null);
  const positions = useMemo(() => {
    const arr = new Float32Array(420 * 3);
    for (let i = 0; i < 420; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 16;
      arr[i * 3 + 1] = (Math.random() - 0.35) * 9;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 12;
    }
    return arr;
  }, []);

  useFrame(({ clock }) => {
    if (ref.current) {
      ref.current.rotation.y = clock.getElapsedTime() * 0.045;
      ref.current.rotation.x = Math.sin(clock.getElapsedTime() * 0.15) * 0.04;
    }
  });

  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          count={positions.length / 3}
          array={positions}
          itemSize={3}
        />
      </bufferGeometry>
      <pointsMaterial color="#e8c860" size={0.055} transparent opacity={0.78} sizeAttenuation />
    </points>
  );
}

function CameraRig() {
  useFrame(({ camera, clock, mouse }) => {
    const t = clock.getElapsedTime();
    camera.position.x = Math.sin(t * 0.25) * 1.1 + mouse.x * 0.55;
    camera.position.y = 1.45 + Math.sin(t * 0.35) * 0.25 + mouse.y * 0.25;
    camera.position.z = 7.4;
    camera.lookAt(0, 0.1, 0);
  });
  return null;
}

export const ChessHero3D: React.FC = () => {
  const reduced = usePrefersReducedMotion();
  return (
    <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
      <WebGLErrorBoundary>
        <Canvas dpr={[1, 2]} camera={{ position: [0, 1.5, 7.4], fov: 42 }}>
          <color attach="background" args={['#050507']} />
          <fog attach="fog" args={['#050507', 7, 17]} />
          <ambientLight intensity={0.45} />
          <pointLight position={[4, 6, 5]} intensity={60} color="#fff1c4" />
          <pointLight position={[-5, 3, -3]} intensity={35} color="#d4af37" />
          <spotLight position={[0, 8, 3]} angle={0.45} penumbra={0.8} intensity={90} color="#ffe7a0" />

          {!reduced && <CameraRig />}
          <GoldParticles />
          <AnimatedBoardFloor />
          <KingPiece position={[0, -1.5, 0]} scale={1.15} reduced={reduced} />
          <QueenPiece position={[-2.35, -1.52, -0.7]} color="#c4cad4" speed={reduced ? 0 : -0.6} scale={0.78} />
          <QueenPiece position={[2.35, -1.52, -0.7]} color="#d4af37" speed={reduced ? 0 : 0.65} scale={0.78} />
        </Canvas>
      </WebGLErrorBoundary>
    </div>
  );
};
