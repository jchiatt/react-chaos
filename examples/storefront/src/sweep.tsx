import { createRoot } from 'react-dom/client';
import { ChaosError } from 'react-chaos';
import {
  runBlastRadius,
  type BlastRadiusOptions,
  type BlastRadiusViolation,
} from 'react-chaos/experiment';
import { Store, type Layout } from './Store';

/**
 * Mounts each experiment into a fresh root inside `host`. The sweep injects a
 * fault on purpose in every mount, so the root keeps quiet about the chaos
 * errors its boundaries catch and still logs anything else.
 */
export function mountInto(host: HTMLElement): BlastRadiusOptions['mount'] {
  return (element) => {
    const container = host.appendChild(document.createElement('div'));
    const root = createRoot(container, {
      onCaughtError(error) {
        if (!(error instanceof ChaosError)) console.error(error);
      },
    });
    root.render(element);
    return () => {
      root.unmount();
      container.remove();
    };
  };
}

/** The same sweep the Chaos Lab runs in the browser and Vitest runs in CI. */
export function sweepStore(
  layout: Layout,
  host: HTMLElement,
  options: Partial<BlastRadiusOptions> = {},
) {
  return runBlastRadius(<Store layout={layout} />, {
    mount: mountInto(host),
    ...options,
  });
}

export interface PlantedBug {
  title: string;
  why: string;
  fix: string;
  /** The violations this bug causes, as `fault → region`. */
  violations: Array<Pick<BlastRadiusViolation, 'fault' | 'region' | 'kind'>>;
}

/** What the buggy layout gets wrong, so the lab can explain its findings. */
export const plantedBugs: PlantedBug[] = [
  {
    title: 'One boundary around the whole sidebar',
    why: 'The order and the recommendations share a column, so they got one error boundary. A crash in either takes the other down: a broken carousel empties the bag.',
    fix: 'Give the order and the recommendations a boundary each.',
    violations: [
      { fault: 'cart-items', region: 'recommendations', kind: 'spread' },
      { fault: 'recommendations', region: 'cart', kind: 'spread' },
    ],
  },
  {
    title: 'A boundary around the card input alone',
    why: 'When the card field crashes, its fallback replaces only the field. The Pay button stays on screen and clickable: the half-working checkout from Brandon Dail’s post.',
    fix: 'Put one boundary around the whole payment form, so card and Pay fall together.',
    violations: [{ fault: 'card-input', region: 'pay', kind: 'half-alive' }],
  },
];
