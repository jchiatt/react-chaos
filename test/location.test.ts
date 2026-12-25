import { afterEach, describe, expect, test } from 'vitest';
import { readChaosFaultsFromLocation, readChaosSeedFromLocation } from '../src';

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

describe('readChaosFaultsFromLocation', () => {
  test('is undefined when the URL names no fault', () => {
    window.history.replaceState(null, '', '/?chaos=seed');
    expect(readChaosFaultsFromLocation()).toBeUndefined();
  });

  test('reads every ?chaos-fault=<id>, decoded', () => {
    window.history.replaceState(
      null,
      '',
      '/?chaos-fault=card-input&chaos-fault=a%20b',
    );
    expect(readChaosFaultsFromLocation()).toEqual(['card-input', 'a b']);
  });
});
