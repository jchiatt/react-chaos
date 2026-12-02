import { useState, type ReactNode } from 'react';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import {
  Chaos,
  ChaosError,
  SteadyState,
  useChaos,
  withChaos,
} from 'react-chaos';
import {
  featured,
  initialCart,
  money,
  recommendations,
  reviews,
  type Line,
  type Product,
} from './catalog';
import { Pot } from './Pot';

/**
 * `buggy` has two boundary mistakes planted in it; `fixed` corrects both.
 * The Chaos Lab and the Vitest sweep find them without being told where.
 */
export type Layout = 'buggy' | 'fixed';

export function Store({ layout }: { layout: Layout }) {
  const [cart, setCart] = useState<Line[]>(initialCart);
  const add = (product: Product) =>
    setCart((lines) =>
      lines.some((line) => line.product.id === product.id)
        ? lines.map((line) =>
            line.product.id === product.id
              ? { ...line, quantity: line.quantity + 1 }
              : line,
          )
        : [...lines, { product, quantity: 1 }],
    );
  const count = cart.reduce((sum, line) => sum + line.quantity, 0);

  const order = <Order cart={cart} layout={layout} />;
  const picks = <Recommendations onAdd={add} />;

  return (
    <div className="store">
      <SteadyState id="header">
        <Header count={count} />
      </SteadyState>

      <div className="layout">
        <main className="main">
          <Boundary title="This product could not be shown.">
            <SteadyState id="product">
              <ProductDetails onAdd={() => add(featured)} />
            </SteadyState>
          </Boundary>
          <Boundary title="Reviews are unavailable right now.">
            <SteadyState id="reviews">
              <Chaos id="reviews">
                <Reviews />
              </Chaos>
            </SteadyState>
          </Boundary>
        </main>

        <aside className="aside">
          {layout === 'buggy' ? (
            // Planted bug 1, an oversized boundary: the sidebar component got
            // one boundary, so a crash in the recommendations takes the order
            // (cart and checkout) down with it, and the other way round.
            <Boundary title="Something went wrong in the sidebar.">
              {order}
              {picks}
            </Boundary>
          ) : (
            <>
              <Boundary title="Your order could not be loaded. Nothing was charged.">
                {order}
              </Boundary>
              <Boundary title="Recommendations are taking a break.">
                {picks}
              </Boundary>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function Header({ count }: { count: number }) {
  return (
    <header className="header">
      <a className="logo" href="#">
        <span className="logo-mark" aria-hidden="true" /> Kiln
      </a>
      <nav className="nav">
        <a href="#">Mugs</a>
        <a href="#">Bowls</a>
        <a href="#">Vases</a>
        <a href="#">Journal</a>
      </nav>
      <div className="header-end">
        <span className="bag">
          Bag <span className="badge">{count}</span>
        </span>
        <ErrorBoundary
          fallback={<span className="avatar avatar-fallback">?</span>}
        >
          <SteadyState id="avatar">
            <Avatar name="Ada Lovelace" />
          </SteadyState>
        </ErrorBoundary>
      </div>
    </header>
  );
}

const Avatar = withChaos(
  ({ name }: { name: string }) => (
    <span className="avatar" title={name}>
      {name
        .split(' ')
        .map((part) => part[0])
        .join('')}
    </span>
  ),
  { id: 'avatar' },
);

function ProductDetails({ onAdd }: { onAdd: () => void }) {
  // useChaos: the region around this component shares its id, so the sweep
  // knows the region may fall with it.
  useChaos({ id: 'product' });
  return (
    <section className="card product">
      <div className="product-art">
        <Pot product={featured} size={260} />
      </div>
      <div className="product-info">
        <p className="eyebrow">Handmade in small batches</p>
        <h1>{featured.name}</h1>
        <p className="price">{money(featured.price)}</p>
        <p className="lede">
          Thrown on the wheel from Pacific stoneware and dipped twice, so the
          blue breaks to slate where the glaze runs thin. 12 oz, dishwasher
          safe.
        </p>
        <button className="button primary" onClick={onAdd}>
          Add to bag
        </button>
      </div>
    </section>
  );
}

function Reviews() {
  return (
    <section className="card">
      <h2>Reviews</h2>
      <ul className="reviews">
        {reviews.map((review) => (
          <li key={review.author}>
            <span className="stars" aria-label={`${review.stars} of 5 stars`}>
              {'★'.repeat(review.stars)}
              {'☆'.repeat(5 - review.stars)}
            </span>
            <p>{review.text}</p>
            <span className="muted">{review.author}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Order({ cart, layout }: { cart: Line[]; layout: Layout }) {
  const [paid, setPaid] = useState(false);
  const total = cart.reduce(
    (sum, line) => sum + line.product.price * line.quantity,
    0,
  );
  const card = (
    <SteadyState id="card">
      <CardInput />
    </SteadyState>
  );
  // Pay is useless without the card input: the sweep checks they fall together.
  const pay = (
    <SteadyState id="pay" requires={['card']}>
      <button
        className="button primary wide"
        onClick={() => setPaid(true)}
        disabled={paid}
      >
        {paid ? 'Paid. Thank you!' : `Pay ${money(total)}`}
      </button>
    </SteadyState>
  );

  return (
    <section className="card order">
      <SteadyState id="cart">
        <h2>Your bag</h2>
        <Chaos id="cart-items">
          <ul className="lines">
            {cart.map((line) => (
              <li key={line.product.id}>
                <Pot product={line.product} size={44} />
                <span className="line-name">
                  {line.product.name}
                  <span className="muted"> × {line.quantity}</span>
                </span>
                <span>{money(line.product.price * line.quantity)}</span>
              </li>
            ))}
          </ul>
        </Chaos>
        <p className="total">
          <span>Total</span>
          <strong>{money(total)}</strong>
        </p>
      </SteadyState>

      <SteadyState id="checkout" requires={['cart']}>
        <h2>Checkout</h2>
        <label className="field">
          <span>Email</span>
          <input type="email" defaultValue="ada@example.com" />
        </label>
        {layout === 'buggy' ? (
          // Planted bug 2, a boundary too low: only the card input has one,
          // so when it crashes the Pay button stays on screen and clickable.
          <>
            <Boundary title="The card field failed to load.">{card}</Boundary>
            {pay}
          </>
        ) : (
          <Boundary title="Payment is unavailable. You have not been charged.">
            {card}
            {pay}
          </Boundary>
        )}
      </SteadyState>
    </section>
  );
}

const CardInput = withChaos(
  () => (
    <label className="field">
      <span>Card</span>
      <input inputMode="numeric" defaultValue="4242 4242 4242 4242" />
    </label>
  ),
  { id: 'card-input' },
);

function Recommendations({ onAdd }: { onAdd: (product: Product) => void }) {
  return (
    <SteadyState id="recommendations">
      <Chaos id="recommendations">
        <section className="card">
          <h2>Complete the set</h2>
          <ul className="picks">
            {recommendations.map((product) => (
              <li key={product.id}>
                <Pot product={product} size={72} />
                <span>{product.name}</span>
                <span className="muted">{money(product.price)}</span>
                <button
                  className="button small"
                  onClick={() => onAdd(product)}
                  aria-label={`Add ${product.name} to bag`}
                >
                  Add
                </button>
              </li>
            ))}
          </ul>
        </section>
      </Chaos>
    </SteadyState>
  );
}

function Boundary({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ErrorBoundary
      fallbackRender={(props) => <Fallback title={title} {...props} />}
    >
      {children}
    </ErrorBoundary>
  );
}

function Fallback({ title, error }: FallbackProps & { title: string }) {
  return (
    <div className="card fallback" role="alert">
      <span className="fallback-icon">🐒</span>
      <div>
        <p>{title}</p>
        {error instanceof ChaosError && (
          <p className="muted">
            Chaos in <code>{error.id}</code>
            {error.targeted ? ' (targeted fault)' : ` (seed ${error.seed})`}
          </p>
        )}
      </div>
    </div>
  );
}
