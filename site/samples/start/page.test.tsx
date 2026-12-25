// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { ErrorBoundary } from 'react-error-boundary';
import { test } from 'vitest';
import { Chaos, ChaosProvider } from 'react-chaos';

function Page() {
  return (
    <>
      <h1>Good morning</h1>
      <ErrorBoundary fallback={<p>No news right now.</p>}>
        <Chaos id="news">
          <p>Today: rain, then sun.</p>
        </Chaos>
      </ErrorBoundary>
    </>
  );
}

test('the page stands when the news crashes', () => {
  render(
    <ChaosProvider enabled faults={['news']}>
      <Page />
    </ChaosProvider>,
  );
  screen.getByText('No news right now.');
  screen.getByText('Good morning');
});
