'use client';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useState } from 'react';

const Panel = dynamic(() => import('./panel'), {
  loading: () => <p>Loading…</p>,
});

export default function Page() {
  const [name, setName] = useState('');
  const [open, setOpen] = useState(false);
  return (
    <main>
      <h1>New project</h1>
      <label>
        Name <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <button onClick={() => setOpen(true)}>Invite</button>
      <Link href="/reports" prefetch={false}>
        Reports
      </Link>
      <p>build {process.env.NEXT_PUBLIC_BUILD}</p>
      {open && <Panel />}
    </main>
  );
}
