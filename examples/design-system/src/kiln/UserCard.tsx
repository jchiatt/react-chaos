import { initials } from './Avatar';
import { useKilnMode } from './mode';

export interface UserCardProps {
  name: string;
  email: string;
  role: string;
}

/**
 * Planted bug: a long name is cut with an ellipsis, and nothing offers the
 * rest: no `title`, no tooltip. "Maximiliana Wolfesch…" is all anyone sees.
 * Fix: the full name in `title`.
 */
export function UserCard({ name, email, role }: UserCardProps) {
  const mode = useKilnMode();
  return (
    <article className="kiln-usercard">
      <span className="kiln-usercard__initials" aria-hidden="true">
        {initials(name)}
      </span>
      <div className="kiln-usercard__text">
        <div
          className="kiln-usercard__name"
          title={mode === 'fixed' ? name : undefined}
        >
          {name}
        </div>
        <div className="kiln-usercard__email">{email}</div>
      </div>
      <span className="kiln-usercard__role">{role}</span>
    </article>
  );
}
