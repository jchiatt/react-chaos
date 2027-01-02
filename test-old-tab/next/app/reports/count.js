'use client';
import { useState } from 'react';

export function Count() {
  const [count, setCount] = useState(0);
  return (
    <button onClick={() => setCount(count + 1)}>
      {count}, build {process.env.NEXT_PUBLIC_BUILD}
    </button>
  );
}
