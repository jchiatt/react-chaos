import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { Bug } from './bugs';
import { gateSchema, type Signup } from './schema';

type Field = 'name' | 'email' | 'website' | 'tip';
type Errors = Partial<Record<Field, string>>;

/**
 * The Kiln Club signup form. `fixed` lists the planted bugs that are fixed;
 * the rest stay planted.
 */
export function SignupForm({
  fixed,
  onSubmit,
}: {
  fixed: ReadonlySet<Bug>;
  onSubmit: (signup: Signup) => void;
}) {
  const gate = useMemo(() => gateSchema(fixed), [fixed]);
  const [errors, setErrors] = useState<Errors>({});

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const result = gate.safeParse(Object.fromEntries(new FormData(form)));
    if (!result.success) {
      const next: Errors = {};
      for (const issue of result.error.issues) {
        const field = issue.path[0] as Field;
        next[field] ??= issue.message;
      }
      setErrors(next);
      form
        .querySelector<HTMLElement>(`[name="${Object.keys(next)[0]}"]`)
        ?.focus();
      return;
    }
    setErrors({});
    onSubmit(result.data);
  }

  const clear = (field: Field) => () =>
    setErrors((current) =>
      current[field] ? { ...current, [field]: undefined } : current,
    );

  return (
    <form
      className="signup"
      aria-label="Join the Kiln Club"
      noValidate
      onSubmit={submit}
    >
      <Row
        id="name"
        label="Your name"
        hint="As you'd like it on your member card."
        error={errors.name}
      >
        {(props) => (
          <input
            {...props}
            name="name"
            autoComplete="name"
            // Planted bug: the input stops at 20 though the schema allows 40.
            maxLength={fixed.has('name') ? undefined : 20}
            onChange={clear('name')}
          />
        )}
      </Row>

      {fixed.has('email') ? (
        <Row
          id="email"
          label="Email"
          hint="For studio news, a few times a year."
          error={errors.email}
        >
          {(props) => (
            <input
              {...props}
              name="email"
              type="email"
              autoComplete="email"
              onChange={clear('email')}
            />
          )}
        </Row>
      ) : (
        <InlineEmail error={errors.email} onChange={clear('email')} />
      )}

      <Row
        id="website"
        label="Website"
        optional
        hint="Your shop or portfolio, shown on your member card."
        error={errors.website}
      >
        {(props) => (
          <input
            {...props}
            name="website"
            type="url"
            autoComplete="url"
            onChange={clear('website')}
          />
        )}
      </Row>

      <Row
        id="tip"
        label="Tip for the studio fund"
        hint="Kiln time for students who can't pay. $0 to $100."
        error={errors.tip}
        prefix="$"
      >
        {(props) =>
          fixed.has('tip') ? (
            <input
              {...props}
              name="tip"
              inputMode="decimal"
              onChange={clear('tip')}
            />
          ) : (
            // Planted bug: type="number" with z.coerce.number().
            <input
              {...props}
              name="tip"
              type="number"
              step="any"
              onChange={clear('tip')}
            />
          )
        }
      </Row>

      <button className="join" type="submit">
        Join the Kiln Club
      </button>
    </form>
  );
}

interface ControlProps {
  id: string;
  'aria-describedby': string;
  'aria-invalid': true | undefined;
}

/** A labelled field whose hint and error are linked to its input. */
function Row({
  id,
  label,
  hint,
  error,
  optional,
  prefix,
  children,
}: {
  id: string;
  label: string;
  hint: string;
  error: string | undefined;
  optional?: boolean;
  prefix?: string;
  children: (props: ControlProps) => ReactNode;
}) {
  const control = children({
    id,
    'aria-describedby': error ? `${id}-hint ${id}-error` : `${id}-hint`,
    'aria-invalid': error ? true : undefined,
  });
  return (
    <div className={`row${error ? ' has-error' : ''}`}>
      <label htmlFor={id}>
        {label}
        {optional && <span className="optional"> optional</span>}
      </label>
      {prefix ? (
        <div className="affix">
          <span aria-hidden="true">{prefix}</span>
          {control}
        </div>
      ) : (
        control
      )}
      <p id={`${id}-hint`} className="hint">
        {hint}
      </p>
      {error && (
        <p id={`${id}-error`} className="error">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Planted bug: a hand-rolled email check on blur. Its pattern drifted from
 * the schema, and its error is shown but never linked to the input.
 */
function InlineEmail({
  error,
  onChange,
}: {
  error: string | undefined;
  onChange: () => void;
}) {
  const [inline, setInline] = useState<string>();
  const shown = error ?? inline;
  return (
    <div className={`row${shown ? ' has-error' : ''}`}>
      <label htmlFor="email">Email</label>
      <input
        id="email"
        name="email"
        type="email"
        autoComplete="email"
        onChange={() => {
          setInline(undefined);
          onChange();
        }}
        onBlur={(event) =>
          setInline(
            /^\S+@\S+$/.test(event.currentTarget.value)
              ? undefined
              : 'Enter your email.',
          )
        }
      />
      <p className="hint">For studio news, a few times a year.</p>
      {shown && <p className="error">{shown}</p>}
    </div>
  );
}
