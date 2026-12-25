import { useKilnMode } from './mode';

export interface Crumb {
  label: string;
  href: string;
}

export interface BreadcrumbsProps {
  items: Crumb[];
}

/**
 * Planted bug: it assumes there is always a current page, the last item, so
 * an empty trail (a page outside the hierarchy, a failed fetch) throws
 * "Cannot read properties of undefined". Fix: render nothing when there is
 * nothing to show.
 */
export function Breadcrumbs({ items }: BreadcrumbsProps) {
  const mode = useKilnMode();
  // Crumbs with no label would be empty links, so they are left out.
  const shown = items.filter((item) => item?.label);
  if (mode === 'fixed' && shown.length === 0) return null;
  const current = shown[shown.length - 1]!;
  const trail = shown.slice(0, -1);
  return (
    <nav className="kiln-breadcrumbs" aria-label="Breadcrumb">
      <ol>
        {trail.map((item, i) => (
          <li key={`${item.href}-${i}`}>
            <a href={item.href}>{item.label}</a>
          </li>
        ))}
        <li aria-current="page">{current.label}</li>
      </ol>
    </nav>
  );
}
