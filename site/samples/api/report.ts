import type { BlastRadiusReport } from 'react-chaos/experiment';

// #region report
const report: BlastRadiusReport = {
  ok: false, // no problems, and every crash contained
  sites: ['card-input'],
  regions: [
    { id: 'card', requires: [] },
    { id: 'pay', requires: ['card'] },
  ],
  problems: [], // such as an app that crashed before anything was broken
  rows: [
    {
      fault: 'card-input',
      outcome: 'violated', // or 'contained', 'escaped', 'unreached'
      regions: { card: 'down', pay: 'up' },
      violations: [
        {
          fault: 'card-input',
          region: 'pay',
          kind: 'half-alive', // or 'spread'
          message: '"pay" stayed up while "card", which it requires, was down.',
        },
      ],
      replay: '?chaos-fault=card-input',
    },
  ],
  violations: [], // those of every row, in order
  summary: { faults: 1, contained: 0, violated: 1, escaped: 0, unreached: 0 },
};
// #endregion report
export { report };
