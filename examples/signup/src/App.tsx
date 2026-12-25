import { useCallback, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { FuzzLab } from './FuzzLab';
import { fixedQuery, readFixed, type Bug } from './bugs';
import type { Signup } from './schema';
import { SignupForm } from './SignupForm';

export function App() {
  const [fixed, setFixed] = useState<Set<Bug>>(() => readFixed());
  const [formKey, setFormKey] = useState(0);
  const [member, setMember] = useState<Signup | null>(null);
  const lastSent = useRef<Signup | undefined>(undefined);

  const onSubmit = useCallback((signup: Signup) => {
    lastSent.current = signup;
    setMember(signup);
  }, []);

  const toggle = (bug: Bug) => {
    const next = new Set(fixed);
    if (next.has(bug)) next.delete(bug);
    else next.add(bug);
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${fixedQuery(next)}`,
    );
    setFixed(next);
    setFormKey((key) => key + 1);
    setMember(null);
  };

  return (
    <div className="page">
      <header className="masthead">
        <span className="logo" aria-hidden="true">
          🏺
        </span>
        <span className="brand">Kiln</span>
        <nav aria-label="Studio">
          <a href="#classes">Classes</a>
          <a href="#firings">Firings</a>
          <a href="#club" aria-current="page">
            Club
          </a>
        </nav>
      </header>

      <main className="club">
        <section className="pitch">
          <p className="eyebrow">Kiln Club</p>
          <h1>Join the people who keep the kiln warm.</h1>
          <p className="lede">
            Members get open-studio hours, first pick of glaze nights, and a
            card with their name fired into it.
          </p>
          <div className="card-preview" aria-live="polite">
            {member ? <MemberCard member={member} /> : <EmptyCard />}
          </div>
        </section>

        <section className="panel" aria-labelledby="join-heading">
          <h2 id="join-heading">Become a member</h2>
          <p className="muted">
            Membership is free. The tip keeps student kiln time free too.
          </p>
          <SignupForm key={formKey} fixed={fixed} onSubmit={onSubmit} />
        </section>
      </main>

      <FuzzLab
        fixed={fixed}
        onToggle={toggle}
        form={() => document.querySelector<HTMLFormElement>('form.signup')}
        reset={() => flushSync(() => setFormKey((key) => key + 1))}
        sent={() => lastSent.current}
      />
    </div>
  );
}

function MemberCard({ member }: { member: Signup }) {
  return (
    <div className="member">
      <p className="member-label">Member · Kiln Club</p>
      <p className="member-name">{member.name}</p>
      <p className="member-meta">{member.email}</p>
      {member.website && (
        // With the website bug planted, javascript:alert(1) reaches this href.
        // React 19 blocks javascript: URLs here; an email, a server-rendered
        // page or another renderer showing the stored value might not.
        <a className="member-link" href={member.website}>
          Visit their website →
        </a>
      )}
      <p className="member-tip">
        Tipped <strong>${member.tip.toFixed(2)}</strong> to the studio fund
      </p>
    </div>
  );
}

function EmptyCard() {
  return (
    <div className="member empty">
      <p className="member-label">Member · Kiln Club</p>
      <p className="member-name">Your name here</p>
      <p className="member-meta">Sign up to see your card.</p>
    </div>
  );
}
