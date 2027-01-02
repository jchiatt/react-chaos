// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { ErrorBoundary } from 'react-error-boundary';
import { expect, test } from 'vitest';
import { Chaos, SteadyState } from 'react-chaos';
import { formatBlastRadius, runBlastRadius } from 'react-chaos/experiment';

// #region fixed
function Part({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <ErrorBoundary fallback={<p>This is not working right now.</p>}>
      <SteadyState id={id}>
        <Chaos id={id}>{children}</Chaos>
      </SteadyState>
    </ErrorBoundary>
  );
}
// #endregion fixed

function Page() {
  return (
    <>
      <Part id="menu">Books, Events, Opening hours</Part>
      <Part id="search">Find a book</Part>
      <Part id="loans">Two books are due on Friday</Part>
      <Part id="events">Story time, Saturday at ten</Part>
      <Part id="footer">Town library</Part>
    </>
  );
}

test('every crash is contained', async () => {
  const report = await runBlastRadius(<Page />, {
    mount: (element) => render(element),
  });
  expect(report.ok, formatBlastRadius(report)).toBe(true);
});
