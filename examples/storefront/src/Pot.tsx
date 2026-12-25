import { useId } from 'react';
import type { Product } from './catalog';

/** A small drawing of a ceramic piece, so the example needs no image files. */
export function Pot({ product, size }: { product: Product; size: number }) {
  const gradient = useId();
  const [top, bottom] = product.glaze;
  const fill = `url(#${gradient})`;
  return (
    <svg
      className="pot"
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role="img"
      aria-label={product.name}
    >
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={top} />
          <stop offset="100%" stopColor={bottom} />
        </linearGradient>
      </defs>
      <ellipse cx="50" cy="88" rx="30" ry="4" fill="#00000014" />
      {product.shape === 'mug' && (
        <>
          <path
            d="M70 40 q16 0 16 14 q0 14 -16 14"
            fill="none"
            stroke={bottom}
            strokeWidth="6"
          />
          <path
            d="M26 26 h46 v50 q0 10 -10 10 h-26 q-10 0 -10 -10 z"
            fill={fill}
          />
          <ellipse cx="49" cy="26" rx="23" ry="4" fill="#ffffff55" />
        </>
      )}
      {product.shape === 'bowl' && (
        <>
          <path d="M14 44 h72 q-4 40 -36 42 q-32 -2 -36 -42 z" fill={fill} />
          <ellipse cx="50" cy="44" rx="36" ry="6" fill="#ffffff66" />
          {[22, 38, 55, 70, 30, 62].map((x, i) => (
            <circle
              key={x}
              cx={x}
              cy={56 + (i % 3) * 8}
              r="1.2"
              fill="#6b5a45"
            />
          ))}
        </>
      )}
      {product.shape === 'vase' && (
        <>
          <path
            d="M42 12 h16 v10 q0 8 10 18 q10 12 6 28 q-4 18 -24 18 q-20 0 -24 -18 q-4 -16 6 -28 q10 -10 10 -18 z"
            fill={fill}
          />
          <ellipse cx="50" cy="12" rx="8" ry="2" fill="#ffffff55" />
        </>
      )}
      {product.shape === 'cup' && (
        <>
          <path
            d="M18 50 h28 l-3 32 q-1 4 -5 4 h-12 q-4 0 -5 -4 z"
            fill={fill}
          />
          <path
            d="M54 44 h28 l-3 38 q-1 4 -5 4 h-12 q-4 0 -5 -4 z"
            fill={fill}
          />
          <ellipse cx="32" cy="50" rx="14" ry="3" fill="#ffffff55" />
          <ellipse cx="68" cy="44" rx="14" ry="3" fill="#ffffff55" />
        </>
      )}
      {product.shape === 'plate' && (
        <>
          <ellipse cx="50" cy="62" rx="40" ry="18" fill={fill} />
          <ellipse cx="50" cy="60" rx="26" ry="10" fill="#ffffff44" />
        </>
      )}
    </svg>
  );
}
