import { StrictMode, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import {
  Chaos,
  ChaosError,
  ChaosProvider,
  readChaosSeedFromLocation,
  useChaos,
  withChaos,
} from '../src';
import './index.css';

function newSeed() {
  return Math.random().toString(36).slice(2, 8);
}

/** Keeps the seed in the URL so any page you see can be replayed by sharing its link. */
function showSeedInUrl(seed: string) {
  const url = new URL(window.location.href);
  url.searchParams.set('chaos', seed);
  window.history.replaceState(null, '', url);
}

function Demo() {
  const [seed, setSeed] = useState(
    () => readChaosSeedFromLocation() ?? newSeed(),
  );
  showSeedInUrl(seed);

  return (
    // The demo always runs chaos. In an app: enabled={seed !== undefined}.
    <ChaosProvider enabled seed={seed}>
      <header className="header">
        <h1>🔥🐒💥 React Chaos</h1>
        <p>
          Seed <code>{seed}</code>. Reload and the same parts fail; share the
          link to replay them.
        </p>
        <button className="button" onClick={() => setSeed(newSeed())}>
          Reroll
        </button>
      </header>
      <main className="wrapper">
        <Panel
          className="one"
          title="withChaos(Profile, { id, level: 3 })"
          seed={seed}
        >
          <ProfileWithChaos name="Ada" />
        </Panel>
        <Panel className="two" title="<Chaos id probability={0.5}>" seed={seed}>
          <Chaos id="feed" probability={0.5}>
            <Line text="Feed item one" />
            <Line text="Feed item two" />
            <Line text="Feed item three" />
          </Chaos>
        </Panel>
        <Panel
          className="three"
          title="useChaos({ id, probability: 0.3 })"
          seed={seed}
        >
          <Cart />
        </Panel>
      </main>
    </ChaosProvider>
  );
}

function Panel(props: {
  className: string;
  title: string;
  seed: string;
  children: ReactNode;
}) {
  return (
    <section className={`container child ${props.className}`}>
      <h2>{props.title}</h2>
      {/* resetKeys: a new seed clears the fallback and rolls again. */}
      <ErrorBoundary FallbackComponent={Fallback} resetKeys={[props.seed]}>
        {props.children}
      </ErrorBoundary>
    </section>
  );
}

function Fallback({ error }: FallbackProps) {
  return (
    <div className="fallback">
      <span>I'm handling the error gracefully. 💅</span>
      {error instanceof ChaosError && (
        <small>
          Chaos in “{error.id}” (seed {error.seed}, p = {error.probability})
        </small>
      )}
    </div>
  );
}

const Line = ({ text }: { text: string }) => <pre>{text}</pre>;

function Profile({ name }: { name: string }) {
  return <Line text={`Profile: ${name}`} />;
}
// An explicit id survives minification; a production build renames Profile.
const ProfileWithChaos = withChaos(Profile, { id: 'profile', level: 3 });

function Cart() {
  useChaos({ id: 'cart', probability: 0.3 });
  return <Line text="Cart: 2 items" />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
);
