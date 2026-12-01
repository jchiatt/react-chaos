/** The error react-chaos throws, so boundaries and logs can tell chaos from real bugs. */
export class ChaosError extends Error {
  readonly seed: string;
  readonly id: string;
  readonly probability: number;

  constructor(
    message: string,
    details: { seed: string; id: string; probability: number },
  ) {
    super(message);
    this.name = 'ChaosError';
    this.seed = details.seed;
    this.id = details.id;
    this.probability = details.probability;
  }
}
