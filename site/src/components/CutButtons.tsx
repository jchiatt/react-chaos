import {
  Button,
  KilnModeContext,
} from '../../../examples/design-system/src/kiln';
import '../../../examples/design-system/src/kiln/kiln.css';

/** The design system example's own button, with its planted bug, given two labels. */
export function CutButtons({
  labels,
}: {
  labels: Array<{ says: string; label: string }>;
}) {
  return (
    <figure className="buttons" inert>
      <KilnModeContext.Provider value="buggy">
        {labels.map(({ says, label }) => (
          <div key={says}>
            <figcaption>{says}</figcaption>
            <Button>{label}</Button>
          </div>
        ))}
      </KilnModeContext.Provider>
    </figure>
  );
}
