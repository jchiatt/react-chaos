import { expect } from 'vitest';
import { report } from './bad-responses';

// #region line
import { formatWords } from 'react-chaos/experiment';

// At the end of the test:
expect(formatWords(report)).toMatchInlineSnapshot();
// #endregion line
