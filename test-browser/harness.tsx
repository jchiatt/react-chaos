import type { ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';

/** Mounts a form for fuzzing and records what it submits. */
export function mountForm(
  render: (onSubmit: (values: unknown) => void) => ReactElement,
) {
  const container = document.body.appendChild(document.createElement('div'));
  let root: Root | undefined;
  const payloads: unknown[] = [];
  const onSubmit = (values: unknown) => payloads.push(values);
  let key = 0;
  const mount = () => {
    root?.unmount();
    root = createRoot(container);
    const element = render(onSubmit);
    flushSync(() => root!.render(<div key={key++}>{element}</div>));
  };
  mount();
  return {
    form: () => container.querySelector('form'),
    reset: mount,
    sent: () => payloads[payloads.length - 1],
    payloads,
    unmount() {
      root?.unmount();
      container.remove();
    },
  };
}
