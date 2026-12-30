import {
  createElement,
  useContext,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ChaosContext } from './context';

export interface SteadyStateProps {
  /** A stable name for a part of the page that matters to users, such as `checkout`. */
  id: string;
  /**
   * Regions this one cannot work without. When one of them is down, this one
   * must be down too: a Pay button that stays up after the card input failed
   * is a half-working form, and the blast radius reports it.
   */
  requires?: readonly string[] | undefined;
  /**
   * Whether this part can be used. Default true. Pass false while it is on the
   * page but out of use, such as a Pay button you disabled because the card
   * input failed: it then counts as down, and its children stay mounted. With
   * nothing broken it has to be true, or a sweep reports a problem.
   */
  available?: boolean | undefined;
  children?: ReactNode;
}

/**
 * Marks a region whose survival a blast-radius sweep measures, and whose
 * content a sweep of bad responses looks for. It renders its children and
 * nothing else, but for an empty `<template>` before and after them during a
 * sweep of bad responses; outside a sweep it does nothing at all. The
 * region is up while it is mounted, committed and available, so a boundary that
 * swaps it for a fallback takes it down, and so does the app with
 * `available={false}`.
 */
export function SteadyState({
  id,
  requires,
  available,
  children,
}: SteadyStateProps): ReactElement {
  const { sweep } = useContext(ChaosContext);
  return sweep ? (
    createElement(sweep.Region, { id, requires, available }, children)
  ) : (
    <>{children}</>
  );
}
