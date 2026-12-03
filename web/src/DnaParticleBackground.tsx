import { useEffect, useRef } from 'react';
import { dnaConfig } from './dnaConfig';
import type { DnaConfig } from './dnaConfig';
import { mountDnaScene } from './dnaScene';
import styles from './DnaParticleBackground.module.css';

interface Props {
  config?: DnaConfig;
  position?: 'absolute' | 'fixed';
}

export function DnaParticleBackground({ config = dnaConfig, position = 'fixed' }: Props) {
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fallback = useRef<HTMLCanvasElement>(null);
  const { colors: [left, middle, right], middleStop } = config.background;

  useEffect(() => {
    if (surface.current && canvas.current && fallback.current) {
      return mountDnaScene(surface.current, canvas.current, fallback.current, config);
    }
  }, [config]);

  return (
    <div
      ref={surface}
      className={styles.background}
      style={{ position, background: `linear-gradient(90deg, ${left}, ${middle} ${middleStop * 100}%, ${right})` }}
      aria-hidden="true"
    >
      <canvas ref={canvas} />
      <canvas ref={fallback} hidden />
    </div>
  );
}
