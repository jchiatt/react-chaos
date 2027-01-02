import { useState } from 'react';
import { RELOADED } from './afterDeploy';

// `deployed` is only pretended here: it makes the import fail as it does when
// the file is gone from the server. A page that loads again has the new
// version, and starts from false. e2e/old-tab.spec.ts tests the real thing.
let deployed = false;
let loaded = false;

export async function loadRules() {
  if (deployed && !loaded)
    throw new TypeError('Failed to fetch dynamically imported module');
  const rules = await import('./Rules');
  loaded = true;
  return rules;
}

/** Lets a visitor deploy under their own tab. */
export function TryDeploy({ mended }: { mended: boolean }) {
  const [said, setSaid] = useState(() =>
    mended && sessionStorage.getItem(RELOADED)
      ? 'The page has loaded again by itself. This is the new version, and what you typed is still there. Now read the club rules.'
      : '',
  );
  const deploy = () => {
    sessionStorage.removeItem(RELOADED);
    deployed = true;
    setSaid(
      loaded
        ? 'You have read the rules already, so this tab has their file. Load the page again, and deploy before you read them.'
        : 'Deployed. Your tab is an old one now, and the file with the rules is gone from the server. Read the club rules.',
    );
  };
  return (
    <aside className="try-deploy" aria-label="Try a deploy">
      <p>
        <strong>
          {mended ? 'The mended form.' : 'The form with the bug.'}
        </strong>{' '}
        Type your name above, deploy, and then read the club rules.
      </p>
      <button type="button" className="button" onClick={deploy}>
        Deploy a new version
      </button>
      <p role="status">{said}</p>
      <p>
        <a
          href={`?rules=${mended ? 'planted' : 'mended'}&deploy=try`}
          // In a tab of its own, so that nothing typed here is lost.
          target="_blank"
        >
          Try {mended ? 'the form with the bug' : 'the mended form'} in another
          tab
        </a>
      </p>
    </aside>
  );
}
