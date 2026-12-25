import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ChaosProvider,
  readChaosFaultsFromLocation,
  readChaosSeedFromLocation,
} from 'react-chaos';
import { ChaosLab } from './ChaosLab';
import { Store, type Layout } from './Store';
import './styles.css';

const layout: Layout =
  new URLSearchParams(window.location.search).get('layout') === 'fixed'
    ? 'fixed'
    : 'buggy';
// ?chaos=<seed> rolls seeded chaos; ?chaos-fault=<id> replays exactly one fault.
const seed = readChaosSeedFromLocation();
const faults = readChaosFaultsFromLocation();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ChaosProvider
      enabled={seed !== undefined || faults !== undefined}
      seed={seed}
      faults={faults}
      probability={0.3}
    >
      <Store layout={layout} />
    </ChaosProvider>
    <ChaosLab layout={layout} seed={seed} faults={faults} />
  </StrictMode>,
);
