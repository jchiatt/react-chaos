export type Shape = 'mug' | 'bowl' | 'vase' | 'cup' | 'plate';

export interface Product {
  id: string;
  name: string;
  price: number;
  shape: Shape;
  /** Glaze colors, top to bottom. */
  glaze: [string, string];
}

export const featured: Product = {
  id: 'tidal-mug',
  name: 'Tidal Stoneware Mug',
  price: 34,
  shape: 'mug',
  glaze: ['#5b7f8c', '#1f3b47'],
};

export const recommendations: Product[] = [
  {
    id: 'speckled-bowl',
    name: 'Speckled Bowl',
    price: 42,
    shape: 'bowl',
    glaze: ['#efe4d2', '#c9b79c'],
  },
  {
    id: 'ash-vase',
    name: 'Ash Glaze Vase',
    price: 88,
    shape: 'vase',
    glaze: ['#9aa38f', '#55604c'],
  },
  {
    id: 'ember-cups',
    name: 'Ember Sake Cups',
    price: 56,
    shape: 'cup',
    glaze: ['#d9824b', '#8f3b1b'],
  },
  {
    id: 'moon-plate',
    name: 'Moon Plate',
    price: 38,
    shape: 'plate',
    glaze: ['#e9e6df', '#b9b2a6'],
  },
];

export const reviews = [
  {
    author: 'Noor',
    stars: 5,
    text: 'The glaze pools darker at the base, like a tide line. Keeps coffee hot for ages.',
  },
  {
    author: 'Tomás',
    stars: 4,
    text: 'Heavier than I expected, in a good way. The handle fits three fingers.',
  },
  {
    author: 'Ines',
    stars: 5,
    text: 'Bought one, came back for three more. Every piece is a little different.',
  },
];

export interface Line {
  product: Product;
  quantity: number;
}

export const initialCart: Line[] = [
  { product: featured, quantity: 1 },
  { product: recommendations[0]!, quantity: 1 },
];

export const money = (amount: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
    amount,
  );
