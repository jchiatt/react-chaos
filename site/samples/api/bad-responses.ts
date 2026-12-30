import type { BadResponsesReport } from 'react-chaos/experiment';

// #region report
const report: BadResponsesReport = {
  ok: false, // no problems, and the page held every time
  regions: [
    { id: 'header', requires: [] },
    { id: 'dashboard', requires: [] },
  ],
  problems: [], // such as a part that was blank from the start
  rows: [
    {
      response: 'profile is null',
      outcome: 'broken', // or 'held', 'escaped', 'unreached'
      regions: { header: 'up', dashboard: 'blank' }, // or 'gone'
      changed: true, // whether anything changed after the response
      unchanged: [], // parts that may still be waiting for it
      kept: [], // parts that had their normal content from the start
      findings: [
        {
          response: 'profile is null',
          region: 'dashboard', // or null, for the whole page
          kind: 'blank', // or 'gone', 'half-alive', 'empty', 'escaped'
          message: '"dashboard" is on the page with nothing to see in it. …',
        },
      ],
    },
  ],
  findings: [], // those of every row, in order
  summary: { responses: 1, held: 0, broken: 1, escaped: 0, unreached: 0 },
};
// #endregion report
export { report };
