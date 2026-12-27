import { useEffect, useState } from 'react';

async function api(path, options = {}) {
  const token = JSON.parse(localStorage.getItem('session'))?.token;
  const res = await fetch('/api' + path, { ...options, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...options.headers } });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/auth/')) dispatchEvent(new Event('expired'));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Server is unreachable'), { status: res.status });
  return data;
}
const rupees = n => '₹' + Number(n).toLocaleString('en-IN');
const when = s => new Date(s.replace(' ', 'T')).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

function useLoad(path) {
  const [state, set] = useState({});
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    api(path).then(data => live && set({ data }), e => live && set({ error: e.message }));
    return () => { live = false; };
  }, [path, tick]);
  return { ...state, reload: () => setTick(t => t + 1) };
}
const Status = ({ error }) => <p className={error ? 'error' : ''} role="status">{error || 'Loading…'}</p>;

function Login({ onLogin }) {
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [isNew, setNew] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const field = name => ({ value: form[name], required: true, onChange: e => setForm({ ...form, [name]: e.target.value }) });
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      onLogin(await api(isNew ? '/auth/register' : '/auth/login', { method: 'POST', body: JSON.stringify(form) }));
    } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <form className="login" onSubmit={submit}>
      <h2>{isNew ? 'Create your account' : 'Log in'}</h2>
      {isNew && <input key="name" {...field('name')} placeholder="Name" aria-label="Name" />}
      <input key="email" {...field('email')} type="email" placeholder="Email" aria-label="Email" />
      <input key="password" {...field('password')} type="password" minLength="8" autoComplete={isNew ? 'new-password' : 'current-password'} placeholder="Password" aria-label="Password" />
      <button disabled={busy}>{busy ? 'Please wait…' : isNew ? 'Create account' : 'Log in'}</button>
      <button type="button" className="ghost" onClick={() => { setNew(!isNew); setError(''); }}>{isNew ? 'I already have an account' : 'Create a new account'}</button>
      {error && <Status error={error} />}
    </form>
  );
}

const length = m => `${Math.floor(m / 60)}h ${m % 60}m`;
// Uses your public/posters/<id>.jpg if present, otherwise the bundled artwork
function Poster({ movie }) {
  const [own, setOwn] = useState(true);
  return (
    <div className="poster">
      <img src={`/posters/${movie.id}.${own ? 'jpg' : 'svg'}`} alt={`${movie.title} poster`} onError={() => setOwn(false)} />
      {!own && <span>{movie.title}</span>}
    </div>
  );
}

function Movies({ query }) {
  const { data, error } = useLoad('/movies');
  const [genre, setGenre] = useState('All');
  if (!data) return <Status error={error} />;

  const genres = ['All', ...new Set(data.map(m => m.genre))];
  const shown = data.filter(m => (genre === 'All' || m.genre === genre) && m.title.toLowerCase().includes(query.trim().toLowerCase()));
  const meta = m => `${m.genre}, ${m.language}, ${length(m.duration_min)}`;

  const next = data.find(m => !m.started && m.available > 0);
  return (<>
    {next && (
      <section className="hero">
        <img className="backdrop" src={`/posters/${next.id}.jpg`} alt="" onError={e => { e.currentTarget.hidden = true; }} />
        <div className="hero-copy">
          <h1>{next.title}</h1>
          <p className="hero-time">Next show {when(next.show_time)}</p>
          <p>{next.description}</p>
          <p className="muted">{meta(next)}. {next.available} seats left.</p>
          <a className="button" href={`#/seats/${next.id}`}>Book tickets</a>
        </div>
        <Poster key={next.id} movie={next} />
      </section>
    )}
    <div className="wrap">
    <div className="toolbar" id="movies"><h2>Movies in Hyderabad</h2><p className="offer">Book 4 or more seats and save 15%</p></div>
    <div className="chips">
      {genres.map(g => <button key={g} aria-pressed={g === genre} onClick={() => setGenre(g)}>{g}</button>)}
    </div>
    {!shown.length && <p>No movies match. Try another title or genre.</p>}
    <div className="grid">
      {[...shown].sort((x, y) => x.started - y.started).map(m => {
        const open = !m.started && m.available > 0;
        const Tag = open ? 'a' : 'div';
        return (
          <Tag className={`card ${open ? '' : 'off'}`} key={m.id} href={open ? `#/seats/${m.id}` : undefined}>
            <Poster movie={m} />
            <h3>{m.title}</h3>
            <p className="muted">{meta(m)}</p>
            <p className="muted">{open ? `${when(m.show_time)}, ${m.available} seats left` : m.started ? 'Booking closed' : 'Sold out'}</p>
          </Tag>
        );
      })}
    </div>
    </div>
  </>);
}

function Seats({ id, user }) {
  const movies = useLoad('/movies');
  const seats = useLoad(`/movies/${id}/seats`);
  const [picked, setPicked] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { const t = setInterval(seats.reload, 5000); return () => clearInterval(t); }, []);
  // drop selections that someone else has just booked
  useEffect(() => { if (seats.data) setPicked(p => p.filter(n => seats.data.some(s => s.seat_no === n && !s.booked))); }, [seats.data]);

  const movie = movies.data?.find(m => m.id === Number(id));
  if (!movie || !seats.data) return <Status error={movies.error || seats.error || (movies.data && !movie && 'Movie not found')} />;

  const price = picked.length * 150;
  const discount = picked.length >= 4 ? price * 15 / 100 : 0;

  function toggle(n) {
    setError('');
    if (picked.includes(n)) setPicked(picked.filter(x => x !== n));
    else if (picked.length === 6) setError('You can book up to 6 seats at a time');
    else setPicked([...picked, n]);
  }
  async function book() {
    setBusy(true);
    setError('');
    // Same selection reuses the same key, even after a refresh or network failure
    const slot = `pending:${user.id}:${id}:${[...picked].sort()}`;
    const key = sessionStorage.getItem(slot) || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    sessionStorage.setItem(slot, key);
    try {
      const { booking } = await api('/bookings', { method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify({ movieId: Number(id), seats: picked }) });
      sessionStorage.removeItem(slot);
      location.hash = `#/booking/${booking.id}`;
    } catch (e) {
      if (e.status < 500) sessionStorage.removeItem(slot);
      setError(e.message);
      seats.reload();
      setBusy(false);
    }
  }

  return (<>
    <div className="page-head">
      <h1>{movie.title}</h1>
      <p className="muted">{when(movie.show_time)}. {movie.language}, {length(movie.duration_min)}.</p>
    </div>
    <div className="booking-layout">
      <div className="hall">
        <div className="screen">Screen this way</div>
        {[...new Set(seats.data.map(s => s.seat_no[0]))].map(row => (
          <div className="seat-row" key={row}>
            <span aria-hidden="true">{row}</span>
            {seats.data.filter(s => s.seat_no[0] === row).map(s => {
              const state = s.booked ? 'booked' : picked.includes(s.seat_no) ? 'selected' : 'available';
              return <button key={s.id} className={`seat ${state}`} disabled={s.booked || movie.started || busy}
                aria-label={`Seat ${s.seat_no}, ${state}`} aria-pressed={state === 'selected'} onClick={() => toggle(s.seat_no)}>{s.seat_no.slice(1)}</button>;
            })}
          </div>
        ))}
        <p className="legend"><span><i className="seat available" />Available</span><span><i className="seat selected" />Selected</span><span><i className="seat booked" />Booked</span></p>
      </div>
      <aside className="summary">
        <h2>Your seats</h2>
        {picked.length
          ? <p className="picked">{[...picked].sort().map(n => <b key={n}>{n}</b>)}</p>
          : <p className="muted">Choose up to 6 seats.</p>}
        <p className="bill"><span>Tickets ({picked.length} × ₹150)</span><span>{rupees(price)}</span></p>
        <p className="bill"><span>Discount</span><span>{rupees(discount)}</span></p>
        <p className="bill total"><span>Total</span><span>{rupees(price - discount)}</span></p>
        {picked.length < 4 && <p className="muted">Add {4 - picked.length} more to get 15% off.</p>}
        <button disabled={!picked.length || busy || movie.started} onClick={book}>{busy ? 'Booking…' : 'Book seats'}</button>
        {movie.started && <Status error="This movie has already started" />}
        {error && <Status error={error} />}
      </aside>
    </div>
  </>);
}

function Confirmation({ id }) {
  const { data: b, error } = useLoad(`/bookings/${id}`);
  if (!b) return <Status error={error} />;
  const ok = b.status === 'CONFIRMED';
  const show = new Date(b.show_time.replace(' ', 'T'));
  const Field = ({ label, children, wide }) => <div className={wide ? 'wide' : ''}><dt>{label}</dt><dd>{children}</dd></div>;
  return (
    <section className="confirm">
      <h1>{ok ? 'Congratulations!' : 'Booking cancelled'}</h1>
      <p className="muted">{ok ? 'Your booking is confirmed. Enjoy the show.' : 'These seats have been released.'}</p>
      <div className="confirm-body">
        <div className="info">
          <h2>Your e-ticket</h2>
          <p>Booked by {b.user_name} on {when(b.booking_date)}.</p>
          {ok && <p>{b.email_enabled ? `A copy of the details is being emailed to ${b.email}.` : 'Download your ticket and show it at the entrance.'}</p>}
          <p className="bill"><span>Ticket price</span><span>{rupees(b.ticket_price)}</span></p>
          <p className="bill"><span>Discount</span><span>{rupees(b.discount)}</span></p>
          <p className="bill total"><span>Final amount</span><span>{rupees(b.total_amount)}</span></p>
          <a className="button" href="#/">Back to home</a>
          <a className="button ghost" href="#/history">My bookings</a>
        </div>
        <div>
          <div className={`ticket ${ok ? '' : 'void'}`}>
            <p className="count">{b.seats.length} movie ticket{b.seats.length > 1 ? 's' : ''}</p>
            <Poster movie={{ id: b.movie_id, title: b.movie }} />
            <h3>{b.movie}</h3>
            <dl>
              <Field label="Date">{show.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</Field>
              <Field label="Time">{show.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</Field>
              <Field label="Paid">{rupees(b.total_amount)}</Field>
              <Field label="Seats" wide>{b.seats.join(', ')}</Field>
              <Field label="Status">{b.status}</Field>
            </dl>
            <div className="barcode" aria-hidden="true" />
            <p className="code">{b.id}</p>
          </div>
          {ok && <button className="download" onClick={() => print()}>Download ticket (PDF)</button>}
        </div>
      </div>
    </section>
  );
}

function History({ user }) {
  const { data, error, reload } = useLoad(`/users/${user.id}/bookings`);
  const [message, setMessage] = useState('');
  const [asking, setAsking] = useState(null);
  async function cancel(id) {
    setAsking(null);
    try { setMessage((await api(`/bookings/${id}/cancel`, { method: 'PATCH' })).message); }
    catch (e) { setMessage(e.message); }
    reload();
  }
  if (!data) return <Status error={error} />;
  return (<>
    <h1>Booking history</h1>
    <p role="status">{message}</p>
    {!data.length && <p>No bookings yet. <a href="#/">Pick a movie</a></p>}
    {data.map(b => (
      <article className="row booking" key={b.id}>
        <Poster movie={{ id: b.movie_id, title: b.movie }} />
        <div className="grow">
          <h2><a href={`#/booking/${b.id}`}>{b.id}</a> {b.movie}</h2>
          <p>{when(b.show_time)}, seats {b.seats.join(', ')}</p>
          <p>{rupees(b.total_amount)} <strong className={b.status}>{b.status}</strong></p>
        </div>
        {b.status === 'CONFIRMED' && (asking === b.id
          ? <div className="ask"><span>Release these seats?</span><button onClick={() => cancel(b.id)}>Yes, cancel</button><button className="ghost" onClick={() => setAsking(null)}>Keep booking</button></div>
          : <button className="ghost" onClick={() => setAsking(b.id)}>Cancel booking</button>)}
      </article>
    ))}
  </>);
}

export default function App() {
  const [session, setSession] = useState(() => JSON.parse(localStorage.getItem('session')));
  const [hash, setHash] = useState(location.hash);
  const [query, setQuery] = useState('');
  useEffect(() => {
    const change = () => setHash(location.hash);
    const expired = () => { localStorage.removeItem('session'); setSession(null); };
    addEventListener('hashchange', change);
    addEventListener('expired', expired);
    return () => { removeEventListener('hashchange', change); removeEventListener('expired', expired); };
  }, []);
  const [, page = '', id] = hash.split('/');
  const home = page === '' || page === 'movies';
  useEffect(() => {
    if (page === 'movies') setTimeout(() => document.getElementById('movies')?.scrollIntoView(), 100);
    else scrollTo(0, 0);
  }, [page]);
  function login(data) {
    localStorage.setItem('session', JSON.stringify(data));
    setSession(data);
    if (page === 'login') location.hash = '#/';
  }
  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    localStorage.removeItem('session');
    setSession(null);
    location.hash = '#/';
  }
  const user = session?.user;
  const brand = <><b>S</b>how<b>R</b>eserve</>;
  const link = (to, name, active) => <a href={to} aria-current={active ? 'page' : undefined}>{name}</a>;
  return (<>
    <header>
      <a className="brand" href="#/">{brand}</a>
      <span className="city">Hyderabad</span>
      <nav>{link('#/', 'Home', page === '')}{link('#/movies', 'Movies', page === 'movies')}{link('#/history', 'My bookings', page === 'history')}</nav>
      <div className="tools">
        <input type="search" placeholder="Search movies…" aria-label="Search movies" value={query} onChange={e => { setQuery(e.target.value); if (page !== 'movies') location.hash = '#/movies'; }} />
        {user ? <button onClick={logout}>Log out</button> : <a className="button" href="#/login">Login</a>}
      </div>
    </header>
    <main className={home ? 'home' : ''}>
      {home ? <Movies query={query} />
        : !user || page === 'login' ? <Login onLogin={login} />
        : page === 'seats' ? <Seats key={id} id={id} user={user} />
        : page === 'booking' ? <Confirmation key={id} id={id} />
        : <History user={user} />}
    </main>
    <footer>ShowReserve. ₹150 per seat, 15% off on 4 or more.</footer>
  </>);
}
