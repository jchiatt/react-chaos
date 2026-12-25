import type { ReactNode } from 'react';

declare const Profile: (props: { name: string }) => ReactNode;
declare const Feed: () => ReactNode;
declare const CartItems: () => ReactNode;

// #region chaos
import { Chaos } from 'react-chaos';

export const page = (
  <Chaos id="feed" probability={0.5}>
    <Feed />
  </Chaos>
);
// #endregion chaos

// #region with-chaos
import { withChaos } from 'react-chaos';

export const ChaoticProfile = withChaos(Profile, {
  id: 'profile',
  probability: 0.3,
});
// #endregion with-chaos

// #region use-chaos
import { useChaos } from 'react-chaos';

export function Cart() {
  useChaos({ id: 'cart', probability: 0.3 });
  return <CartItems />;
}
// #endregion use-chaos
