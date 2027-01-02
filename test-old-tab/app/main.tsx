// The app under test, built by Vite as apps are. `way` is how it handles a
// file that is gone; the test sets it, and `draft`, in localStorage.
import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Link, RouterProvider } from 'react-router';

const way = localStorage.getItem('way');
const draft = localStorage.getItem('draft') === 'yes';

/** Reloads the page, once per tab. */
function reloadOnce() {
  if (sessionStorage.getItem('reloaded')) return false;
  sessionStorage.setItem('reloaded', 'yes');
  window.location.reload();
  return true;
}

// Vite's own recipe: https://vite.dev/guide/build#load-error-handling
if (way === 'vite')
  window.addEventListener('vite:preloadError', () => window.location.reload());

type Load = () => Promise<{ default: ComponentType }>;
const load =
  (get: Load): Load =>
  () =>
    get().catch((error) => {
      if (way === 'guard' && reloadOnce()) return new Promise(() => {});
      throw error;
    });

const getPanel = load(() => import('./Panel'));
const Panel = lazy(getPanel);
const Orders = lazy(load(() => import('./Orders')));

class Boundary extends Component<{ children: ReactNode }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return way === 'prompt' ? (
      <p role="alert">
        A new version is out.{' '}
        <button onClick={() => window.location.reload()}>Reload</button>
      </p>
    ) : (
      <p role="alert">
        Something went wrong.{' '}
        <button onClick={() => this.setState({ failed: false })}>
          Try again
        </button>
      </p>
    );
  }
}

function Form({ children }: { children?: ReactNode }) {
  const [name, setName] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const type = (value: string) => {
    setName(value);
    if (draft) sessionStorage.setItem('name', value);
  };
  // As the guide has it: site/samples/old-tab/state.tsx.
  useEffect(() => {
    if (draft)
      type(field.current!.value || (sessionStorage.getItem('name') ?? ''));
  }, []);
  const panel = open && (
    <Suspense fallback={<p>Loading…</p>}>
      <Panel />
    </Suspense>
  );
  return (
    <main>
      <h1>New project</h1>
      <label>
        Name{' '}
        <input
          ref={field}
          value={name}
          onChange={(e) => type(e.target.value)}
        />
      </label>
      <button onClick={() => setOpen(true)}>Invite</button>
      {children}
      {way === 'boundary' || way === 'prompt' ? (
        <Boundary>{panel}</Boundary>
      ) : (
        panel
      )}
    </main>
  );
}

const home = (
  <Form>
    <Link to="/reports">Reports</Link> <Link to="/orders">Orders</Link>
  </Form>
);
createRoot(document.getElementById('root')!).render(
  // Without a router and its error screen, a crash leaves nothing at all.
  window.location.pathname === '/plain' ? (
    <Form />
  ) : (
    <RouterProvider
      router={createBrowserRouter([
        { path: '/', element: home },
        {
          path: '/reports',
          // The address changes only once this is loaded.
          lazy: async () => ({
            Component: (await load(() => import('./Reports'))()).default,
          }),
        },
        {
          path: '/orders',
          // The address changes first, so a reload lands on the new page.
          element: (
            <Suspense fallback={<p>Loading…</p>}>
              <Orders />
            </Suspense>
          ),
        },
      ])}
    />
  ),
);
