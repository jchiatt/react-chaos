import { useState } from 'react';
import { useKilnMode } from './mode';

export interface AvatarProps {
  name: string;
  src?: string | undefined;
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.slice(0, 2).map((word) => Array.from(word)[0] ?? '');
  return letters.join('').toUpperCase() || '?';
}

/**
 * Planted bug: always an `<img>`, so a missing or failed photo leaves the
 * browser's broken-image box where a face should be. Fix: fall back to the
 * person's initials when there is no `src` or it fails to load.
 */
export function Avatar({ name, src }: AvatarProps) {
  const mode = useKilnMode();
  const [failed, setFailed] = useState<string>();
  if (mode === 'buggy')
    return <img className="kiln-avatar" src={src} alt={name} />;
  if (!src || failed === src)
    return (
      <span
        className="kiln-avatar kiln-avatar--initials"
        role="img"
        aria-label={name || 'Unknown member'}
      >
        {initials(name)}
      </span>
    );
  return (
    <img
      className="kiln-avatar"
      src={src}
      alt={name}
      onError={() => setFailed(src)}
    />
  );
}
