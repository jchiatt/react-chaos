import type { ReactNode } from 'react';
import { defineCase, type CellInfo } from 'react-chaos/gallery';
import {
  Avatar,
  Badge,
  Breadcrumbs,
  Button,
  KilnModeContext,
  MembersTable,
  Toast,
  UserCard,
  type KilnMode,
} from './kiln';

/** A tiny photo, inline so the gallery needs no network. */
export const ANN_PHOTO =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><rect width="56" height="56" fill="#e4c7b1"/><circle cx="28" cy="22" r="10" fill="#8f3d1d"/><rect x="12" y="36" width="32" height="24" rx="12" fill="#8f3d1d"/></svg>',
  );

/**
 * Kiln UI's components and the props that hostile content goes into. Each has
 * an id and a name, because a production build shortens the components' own.
 */
export const cases = [
  defineCase(Button, {
    id: 'button',
    name: 'Button',
    base: { children: 'Save draft', variant: 'primary' },
    text: ['children'],
    width: 240,
    // A button with no label is the caller's bug, not the button's.
    skip: ['empty'],
  }),
  defineCase(Badge, {
    id: 'badge',
    name: 'Badge',
    base: { children: 'Handmade' },
    text: ['children'],
    width: 200,
  }),
  defineCase(Avatar, {
    id: 'avatar',
    name: 'Avatar',
    base: { name: 'Ann Lee', src: ANN_PHOTO },
    text: ['name'],
    images: ['src'],
    width: 120,
  }),
  defineCase(UserCard, {
    id: 'user-card',
    name: 'UserCard',
    base: { name: 'Ann Lee', email: 'ann@kiln.example', role: 'Admin' },
    text: ['name', 'email', 'role'],
    width: 320,
  }),
  defineCase(Toast, {
    id: 'toast',
    name: 'Toast',
    base: { message: 'Moved “Tidal Mug” to your bag.', action: 'Undo' },
    text: ['message', 'action'],
    width: 360,
  }),
  defineCase(Breadcrumbs, {
    id: 'breadcrumbs',
    name: 'Breadcrumbs',
    base: {
      items: [
        { label: 'Shop', href: '/shop' },
        { label: 'Mugs', href: '/shop/mugs' },
        { label: 'Tidal Stoneware Mug', href: '/shop/mugs/tidal' },
      ],
    },
    data: ['items'],
    width: 360,
  }),
  defineCase(MembersTable, {
    id: 'members-table',
    name: 'MembersTable',
    base: {
      caption: 'Studio members',
      rows: [
        { id: 1, name: 'Ann Lee', email: 'ann@kiln.example', role: 'Owner' },
        {
          id: 2,
          name: 'Tomás Ruiz',
          email: 'tomas@kiln.example',
          role: 'Potter',
        },
        {
          id: 3,
          name: 'Ines Okafor',
          email: 'ines@kiln.example',
          role: 'Glazes',
        },
      ],
    },
    text: ['caption'],
    data: ['rows'],
    width: 520,
  }),
];

/** Wraps every gallery cell in Kiln's buggy or fixed mode. */
export function inMode(mode: KilnMode) {
  return (node: ReactNode, _cell: CellInfo) => (
    <KilnModeContext.Provider value={mode}>{node}</KilnModeContext.Provider>
  );
}
