import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { afterDeploy, restoreDraft } from './afterDeploy';
import { loadRules, TryDeploy } from './TryDeploy';

/**
 * `?rules=mended` has the button that survives a deploy, and any other form
 * the planted one.
 */
const params = new URLSearchParams(window.location.search);
/** `?deploy=try` has a box in which a visitor can deploy, and no Fuzz Lab. */
export const tryDeploy = params.has('deploy');
const mended = params.get('rules') === 'mended';

// Planted bug: once a new version is out, this file is gone from the server.
// Nothing catches the error, so the click empties the page, form and all.
const Planted = lazy(loadRules);
const Mended = lazy(() => afterDeploy(loadRules));

export function ClubRules() {
  const [open, setOpen] = useState(false);
  useEffect(restoreDraft, []);
  const Rules = mended ? Mended : Planted;
  const rules = open && (
    <Suspense fallback={null}>
      <Rules onClose={() => setOpen(false)} />
    </Suspense>
  );
  return (
    <div className="club-rules">
      <button type="button" className="button" onClick={() => setOpen(true)}>
        Read the club rules
      </button>
      {mended ? <Sorry>{rules}</Sorry> : rules}
      {tryDeploy && <TryDeploy mended={mended} />}
    </div>
  );
}

/** For the day when the reload did not help. */
class Sorry extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? (
      <p role="alert">
        The rules did not load. You can sign up without them, and nothing you
        typed is lost.
      </p>
    ) : (
      this.props.children
    );
  }
}
