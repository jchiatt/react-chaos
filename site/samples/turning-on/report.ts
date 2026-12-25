import { ChaosError } from 'react-chaos';

export function report(error: unknown) {
  if (error instanceof ChaosError) {
    // A part that was named fails again by its name, one that was picked by its seed.
    const link = error.targeted
      ? `?chaos-fault=${encodeURIComponent(error.id)}`
      : `?chaos=${encodeURIComponent(error.seed)}`;
    console.info(`chaos in ${error.id}, replay with ${link}`);
    return; // not a bug: do not page anybody
  }
  console.error(error);
}
