/** The error react-chaos throws, so boundaries and logs can tell chaos from real bugs. */
export class ChaosError extends Error {
  readonly seed: string;
  readonly id: string;
  readonly probability: number;
  /** True when `id` failed because it was listed in `faults`, not by a seeded roll. */
  readonly targeted: boolean;

  constructor(
    message: string,
    details: {
      seed: string;
      id: string;
      probability: number;
      targeted?: boolean | undefined;
    },
  ) {
    super(message);
    this.name = 'ChaosError';
    this.seed = details.seed;
    this.id = details.id;
    this.probability = details.probability;
    this.targeted = details.targeted ?? false;
  }
}
