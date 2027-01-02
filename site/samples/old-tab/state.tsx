import { useEffect, useRef, useState } from 'react';

export function Signup() {
  // #region state
  const [name, setName] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const type = (value: string) => {
    setName(value);
    sessionStorage.setItem('name', value);
  };
  // After the first render, as a server has no sessionStorage. On a page made
  // by a server, somebody may have typed before React was there: that stays.
  useEffect(() => {
    type(field.current!.value || (sessionStorage.getItem('name') ?? ''));
  }, []);

  return (
    <input ref={field} value={name} onChange={(e) => type(e.target.value)} />
  );
  // #endregion state
}
