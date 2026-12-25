import type { ReactNode } from 'react';

declare const Button: (props: { children: string }) => ReactNode;
declare const Avatar: (props: { name: string; src: string }) => ReactNode;
declare const MembersTable: (props: {
  caption: string;
  rows: Array<{ id: number; name: string; email: string }>;
}) => ReactNode;

// #region cases
import { defineCase } from 'react-chaos/gallery';

export const cases = [
  defineCase(Button, {
    base: { children: 'Save draft' },
    text: ['children'],
  }),
  defineCase(Avatar, {
    base: { name: 'Ann Lee', src: '/ann.png' },
    text: ['name'],
    images: ['src'],
  }),
  defineCase(MembersTable, {
    base: {
      caption: 'Members',
      rows: [{ id: 1, name: 'Ann Lee', email: 'ann@example.com' }],
    },
    text: ['caption'],
    data: ['rows'], // no rows, fields without a value, 500 rows
    width: 520,
  }),
];
// #endregion cases
