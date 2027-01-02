import type { OldTabReport } from 'react-chaos/old-tab';

// #region report
const report: OldTabReport = {
  ok: false, // no problems, and every row held
  files: ['/assets/Rules-BFtURGdX.js'], // what the action loads, and was gone
  elsewhere: [], // what it loads from another origin, and was not gone
  kept: 1, // how many fields `keep` names
  news: true, // whether text came onto the screen without a deploy
  problems: [], // such as an action that loads no file. Then there are no rows
  rows: [
    {
      deploy: '404', // or 'page', 'old page'
      outcome: 'broken', // or 'held', 'unreached' with a `why`
      findings: [
        { kind: 'stuck', message: 'the page did not load again, and …' },
        {
          kind: 'lost',
          message: "getByLabel('Your name') is not on the page any more",
        },
        { kind: 'blank', message: 'there is nothing on the screen' },
      ],
      missing: ['/assets/Rules-BFtURGdX.js'], // what the old tab asked for
      reloads: 0, // how often the page loaded again
      recovered: false, // whether it took `recover`
      again: false, // whether the person had to do the action a second time
      news: false, // whether text came onto the screen. `screen: true` adds it
    },
  ],
};
// #endregion report
export { report };
