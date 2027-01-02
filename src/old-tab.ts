// react-chaos/old-tab: what a person meets whose tab was open during a deploy,
// in a Playwright test. Test-time tooling: apps do not import it.
export { runOldTab } from './oldTab';
export { formatOldTab } from './formatOldTab';
export type {
  OldTabDeploy,
  OldTabFinding,
  OldTabLocator,
  OldTabOptions,
  OldTabPage,
  OldTabReport,
  OldTabRow,
} from './oldTab';
