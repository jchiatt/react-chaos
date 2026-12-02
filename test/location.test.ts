import { afterEach, describe, expect, test } from 'vitest';
import { readChaosSeedFromLocation } from '../src';

afterEach(() => {
  window.history.replaceState(null, '', '/');
  window.localStorage.clear();
});

describe('readChaosSeedFromLocation', () => {
  test('is undefined when nothing asks for chaos', () => {
    expect(readChaosSeedFromLocation()).toBeUndefined();
  });

  test('reads ?chaos=<seed> from the URL', () => {
    window.history.replaceState(null, '', '/checkout?chaos=qa-42');
    expect(readChaosSeedFromLocation()).toBe('qa-42');
  });

  test('falls back to localStorage, and the URL wins over it', () => {
    window.localStorage.setItem('chaos', 'stored');
    expect(readChaosSeedFromLocation()).toBe('stored');
    window.history.replaceState(null, '', '/?chaos=from-url');
    expect(readChaosSeedFromLocation()).toBe('from-url');
  });

  test('an empty ?chaos= is the seed "" and still wins over localStorage', () => {
    window.localStorage.setItem('chaos', 'stored');
    window.history.replaceState(null, '', '/?chaos=');
    expect(readChaosSeedFromLocation()).toBe('');
  });

  test('an empty localStorage value is the seed ""', () => {
    window.localStorage.setItem('chaos', '');
    expect(readChaosSeedFromLocation()).toBe('');
  });
});
