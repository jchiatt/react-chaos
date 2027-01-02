import { useEffect, useState } from 'react';

/** Its data takes a while, and there is no link to it on the page itself. */
export default function Orders() {
  const [here, setHere] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setHere(true), 1500);
    return () => clearTimeout(timer);
  }, []);
  return here ? <h1>Orders</h1> : <p>Loading the orders…</p>;
}
