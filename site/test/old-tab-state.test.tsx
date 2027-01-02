import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, test, vi } from 'vitest';
import { Signup } from '../samples/old-tab/state';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

test('the guide’s draft renders on a server, which has no sessionStorage', () => {
  vi.stubGlobal('sessionStorage', undefined);
  expect(renderToString(<Signup />)).toContain('<input');
});

test('and it is there again after a reload', () => {
  const field = () => screen.getByRole<HTMLInputElement>('textbox');
  render(<Signup />);
  fireEvent.change(field(), { target: { value: 'Ann Lee' } });
  cleanup();
  render(<Signup />);
  expect(field().value).toBe('Ann Lee');
});

test('what is typed before React starts is newer than the draft', async () => {
  const page = document.body.appendChild(document.createElement('div'));
  page.innerHTML = renderToString(<Signup />);
  sessionStorage.setItem('name', 'Ann');
  page.querySelector('input')!.value = 'Ann Lee';
  const root = await act(async () => hydrateRoot(page, <Signup />));
  expect(page.querySelector('input')!.value).toBe('Ann Lee');
  expect(sessionStorage.getItem('name')).toBe('Ann Lee');
  await act(async () => root.unmount());
  page.remove();
});
