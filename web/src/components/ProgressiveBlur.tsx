import type { ReactNode } from 'react';

export interface ProgressiveBlurProps {
  children: ReactNode;
  /** Fraction of height (0..1) where blur begins ramping from 0. Default 0.5 (50%). */
  startFraction?: number;
  /** Maximum blur sigma in pixels at the bottom edge. Default 25. */
  maxSigma?: number;
  /** Number of stacked blurred mask layers (6-8 recommended). Default 7. */
  layers?: number;
  className?: string;
}

export interface ProgressiveBlurLayerSpec {
  layerIndex: number;
  sigmaPx: number;
  startPercent: number;
  fullPercent: number;
}

/**
 * Computes staggered mask stops and progressively increasing blur sigmas
 * from 0 at [startFraction] to [maxSigma] at the bottom edge.
 */
export function buildProgressiveBlurLayers(
  startFraction = 0.5,
  maxSigma = 25,
  layers = 7
): ProgressiveBlurLayerSpec[] {
  const clampedStart = Math.max(0, Math.min(0.95, startFraction));
  const clampedLayers = Math.max(1, Math.min(12, Math.round(layers)));
  const clampedMaxSigma = Math.max(0, maxSigma);
  const span = 1 - clampedStart;

  return Array.from({ length: clampedLayers }, (_, idx) => {
    const i = idx + 1;
    const progress = i / clampedLayers;
    const prevProgress = idx / clampedLayers;
    const sigmaPx = Number((clampedMaxSigma * Math.pow(progress, 1.35)).toFixed(2));
    const startPercent = Number(((clampedStart + prevProgress * span * 0.72) * 100).toFixed(2));
    const fullPercent = Number((Math.min(1, clampedStart + progress * span) * 100).toFixed(2));
    return { layerIndex: i, sigmaPx, startPercent, fullPercent };
  });
}

/**
 * Stacks [layers] copies of [children] with progressively higher CSS blur sigmas,
 * each masked with a staggered transparent-to-opaque vertical linear gradient.
 */
export function ProgressiveBlur({
  children,
  startFraction = 0.5,
  maxSigma = 25,
  layers = 7,
  className = ''
}: ProgressiveBlurProps) {
  const allSpecs = buildProgressiveBlurLayers(startFraction, maxSigma, layers);
  // Cap rendered DOM blur layers to 3 to stay inside mobile/desktop GPU tile budgets
  // while keeping the same smooth progressive ramp from startFraction to maxSigma.
  const specs =
    allSpecs.length <= 3
      ? allSpecs
      : [
          allSpecs[Math.floor((allSpecs.length - 1) * 0.28)]!,
          allSpecs[Math.floor((allSpecs.length - 1) * 0.64)]!,
          allSpecs[allSpecs.length - 1]!
        ];

  return (
    <div className={`progressive-blur-root ${className}`.trim()}>
      <div className="progressive-blur-base">{children}</div>
      {specs.map((spec) => {
        const mask = `linear-gradient(180deg, transparent ${spec.startPercent}%, #000 ${spec.fullPercent}%)`;
        return (
          <div
            key={spec.layerIndex}
            className="progressive-blur-layer"
            aria-hidden="true"
            style={{
              filter: `blur(${spec.sigmaPx}px)`,
              WebkitMaskImage: mask,
              maskImage: mask
            }}
          >
            {children}
          </div>
        );
      })}
    </div>
  );
}
