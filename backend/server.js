import express from 'express';
import mysql from 'mysql2/promise';
import nodemailer from 'nodemailer';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const { DB_HOST, DB_USER, DB_PASSWORD, DB_NAME, PORT = 5000 } = process.env;
const db = mysql.createPool({ host: DB_HOST, user: DB_USER, password: DB_PASSWORD, database: DB_NAME, dateStrings: true, decimalNumbers: true });
const app = express();
app.use(express.json());

const fail = (status, message) => Object.assign(new Error(message), { status });
const posInt = (v, name) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw fail(400, `${name} must be a positive integer`);
  return n;
};
const bookingId = v => {
  const m = /^(?:BK)?(\d{1,9})$/i.exec(v);
  if (!m) throw fail(400, 'Invalid booking ID (example: BK1001)');
  return Number(m[1]);
};
const mustExist = async (table, id, label) => {
  const [[row]] = await db.query('SELECT * FROM ?? WHERE id=?', [table, id]);
  if (!row) throw fail(404, `${label} not found`);
  return row;
};
async function transaction(work) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}
async function findBookings(where, value) {
  const [rows] = await db.query(
    `SELECT b.*, u.name user_name, u.email, m.title movie, m.show_time,
       GROUP_CONCAT(s.seat_no ORDER BY s.seat_no) seats
     FROM bookings b JOIN users u ON u.id=b.user_id JOIN movies m ON m.id=b.movie_id
     JOIN booking_seats bs ON bs.booking_id=b.id JOIN seats s ON s.id=bs.seat_id
     WHERE ${where} GROUP BY b.id ORDER BY b.id DESC`, [value]);
  return rows.map(({ idempotency_key, ...b }) => ({ ...b, id: `BK${b.id}`, seats: b.seats.split(',') }));
}

const { SMTP_HOST, SMTP_PORT = 587, SMTP_USER, SMTP_PASS } = process.env;
const mailer = SMTP_HOST && nodemailer.createTransport({ host: SMTP_HOST, port: Number(SMTP_PORT), secure: Number(SMTP_PORT) === 465, auth: { user: SMTP_USER, pass: SMTP_PASS } });
const sha = v => createHash('sha256').update(v).digest('hex');
const emailOf = body => {
  const email = String(body?.email ?? '').trim().toLowerCase();
  if (email.length > 120 || !/^\S+@\S+\.\S+$/.test(email)) throw fail(400, 'Enter a valid email');
  return email;
};

const derive = promisify(scrypt);
const passwordOf = body => {
  const password = String(body?.password ?? '');
  if (password.length < 8 || password.length > 72) throw fail(400, 'Password must be 8 to 72 characters');
  return password;
};
async function startSession(res, { password_hash, ...user }, status = 200) {
  const token = randomBytes(32).toString('hex');
  await db.query('INSERT INTO sessions VALUES (?,?,NOW() + INTERVAL 1 DAY)', [sha(token), user.id]);
  res.status(status).json({ token, user });
}

app.post('/api/auth/register', async (req, res) => {
  const email = emailOf(req.body);
  const password = passwordOf(req.body);
  const name = String(req.body?.name ?? '').trim();
  if (!name || name.length > 80) throw fail(400, 'Enter your name (up to 80 characters)');
  const salt = randomBytes(16).toString('hex');
  const hash = `${salt}:${(await derive(password, salt, 64)).toString('hex')}`;
  try {
    const [{ insertId }] = await db.query('INSERT INTO users (name,email,password_hash) VALUES (?,?,?)', [name, email, hash]);
    await startSession(res, { id: insertId, name, email }, 201);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw fail(409, 'This email is already registered. Log in instead');
    throw e;
  }
});

app.post('/api/auth/login', async (req, res) => {
  const email = emailOf(req.body);
  const password = passwordOf(req.body);
  const [[user]] = await db.query('SELECT * FROM users WHERE email=?', [email]);
  const [salt, hash] = user?.password_hash.split(':') ?? [];
  if (!user || !timingSafeEqual(await derive(password, salt, 64), Buffer.from(hash, 'hex')))
    throw fail(401, 'Wrong email or password');
  await startSession(res, user);
});

async function auth(req, res, next) {
  const token = req.get('Authorization')?.replace(/^Bearer /, '');
  const [[session]] = await db.query('SELECT user_id FROM sessions WHERE token_hash=? AND expires_at > NOW()', [sha(token || '')]);
  if (!session) throw fail(401, 'Please log in');
  req.userId = session.user_id;
  next();
}
app.post('/api/auth/logout', auth, async (req, res) => {
  await db.query('DELETE FROM sessions WHERE token_hash=?', [sha(req.get('Authorization').replace(/^Bearer /, ''))]);
  res.json({ message: 'Logged out' });
});

app.get('/api/movies', async (req, res) => {
  const [rows] = await db.query(
    `SELECT m.*, m.show_time <= NOW() started, SUM(s.booking_id IS NULL) available
     FROM movies m JOIN seats s ON s.movie_id=m.id GROUP BY m.id ORDER BY m.show_time`);
  res.json(rows.map(r => ({ ...r, started: !!r.started, available: Number(r.available) })));
});

app.get('/api/movies/:id/seats', async (req, res) => {
  const id = posInt(req.params.id, 'movieId');
  await mustExist('movies', id, 'Movie');
  const onlyFree = req.query.status === 'available' ? 'AND booking_id IS NULL' : '';
  const [rows] = await db.query(`SELECT id, seat_no, booking_id IS NOT NULL booked FROM seats WHERE movie_id=? ${onlyFree} ORDER BY seat_no`, [id]);
  res.json(rows.map(s => ({ ...s, booked: !!s.booked })));
});

app.post('/api/bookings', auth, async (req, res) => {
  const key = req.get('Idempotency-Key');
  if (!key || key.length > 64) throw fail(400, 'Idempotency-Key header (max 64 characters) is required');
  const userId = req.userId;
  const movieId = posInt(req.body?.movieId, 'movieId');
  const seats = req.body?.seats;
  if (!Array.isArray(seats) || !seats.length || !seats.every(s => /^[A-D][1-5]$/.test(s)))
    throw fail(400, 'seats must be a non-empty list such as ["A1","A2"]');
  if (seats.length > 6) throw fail(400, 'You cannot book more than 6 seats in one booking');
  if (new Set(seats).size !== seats.length) throw fail(400, 'Duplicate seats in request');
  await mustExist('movies', movieId, 'Movie');

  const replay = async () => {
    const [[row]] = await db.query('SELECT id FROM bookings WHERE user_id=? AND idempotency_key=?', [userId, key]);
    if (!row) return false;
    const [booking] = await findBookings('b.id=?', row.id);
    if (booking.movie_id !== movieId || booking.seats.join() !== [...seats].sort().join())
      throw fail(422, 'Idempotency-Key was already used for a different booking');
    res.status(200).json({ message: 'Booking already processed', booking });
    return true;
  };
  if (await replay()) return;

  let id;
  try {
    id = await transaction(async conn => {
      // The unique key makes a simultaneous duplicate request wait here, then fail
      const [{ insertId }] = await conn.query('INSERT INTO bookings (user_id,movie_id,idempotency_key) VALUES (?,?,?)', [userId, movieId, key]);
      // Row locks: a second user wanting these seats waits until we commit
      const [rows] = await conn.query('SELECT id, seat_no, booking_id FROM seats WHERE movie_id=? AND seat_no IN (?) FOR UPDATE', [movieId, seats]);
      const [[movie]] = await conn.query('SELECT show_time <= NOW() started FROM movies WHERE id=?', [movieId]);
      if (movie.started) throw fail(409, 'This movie has already started');
      if (rows.length !== seats.length) throw fail(404, 'Seat not found');
      const taken = rows.filter(s => s.booking_id).map(s => s.seat_no);
      if (taken.length) throw fail(409, `Already booked: ${taken.join(', ')}`);

      const price = seats.length * 150;
      const discount = seats.length >= 4 ? price * 15 / 100 : 0;
      await conn.query('UPDATE bookings SET ticket_price=?, discount=?, total_amount=? WHERE id=?', [price, discount, price - discount, insertId]);
      await conn.query('UPDATE seats SET booking_id=? WHERE id IN (?)', [insertId, rows.map(s => s.id)]);
      await conn.query('INSERT INTO booking_seats VALUES ?', [rows.map(s => [insertId, s.id])]);
      return insertId;
    });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY' && await replay()) return;
    throw e;
  }
  const [booking] = await findBookings('b.id=?', id);
  if (mailer) mailer.sendMail({ from: SMTP_USER, to: booking.email, subject: `Booking ${booking.id} confirmed`,
    text: `${booking.movie}\nShow: ${booking.show_time}\nSeats: ${booking.seats.join(', ')}\nAmount: Rs ${booking.total_amount}` }).catch(e => console.error(e.message));
  res.status(201).json({ message: 'Booking confirmed', booking });
});

app.get('/api/bookings/:id', auth, async (req, res) => {
  const [booking] = await findBookings('b.id=?', bookingId(req.params.id));
  if (!booking || booking.user_id !== req.userId) throw fail(404, 'Booking not found');
  res.json({ ...booking, email_enabled: !!mailer });
});

app.patch('/api/bookings/:id/cancel', auth, async (req, res) => {
  const id = bookingId(req.params.id);
  await transaction(async conn => {
    const [[b]] = await conn.query('SELECT status, user_id FROM bookings WHERE id=? FOR UPDATE', [id]);
    if (!b || b.user_id !== req.userId) throw fail(404, 'Booking not found');
    if (b.status === 'CANCELLED') throw fail(409, 'Booking is already cancelled');
    await conn.query("UPDATE bookings SET status='CANCELLED' WHERE id=?", [id]);
    await conn.query('UPDATE seats SET booking_id=NULL WHERE booking_id=?', [id]);
  });
  const [booking] = await findBookings('b.id=?', id);
  res.json({ message: 'Booking cancelled, seats released', booking });
});

app.get('/api/users/:id/bookings', auth, async (req, res) => {
  const id = posInt(req.params.id, 'userId');
  if (id !== req.userId) throw fail(403, 'You can only view your own bookings');
  res.json(await findBookings('b.user_id=?', id));
});

app.use((req, res) => res.status(404).json({ error: 'Route not found' }));
app.use((err, req, res, next) => {
  if (err.code === 'ER_LOCK_DEADLOCK' || err.code === 'ER_LOCK_WAIT_TIMEOUT')
    err = fail(409, 'Seats are being booked by someone else. Please try again');
  const status = err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Internal server error' : err.message });
});
app.listen(PORT, () => console.log(`API on http://localhost:${PORT}`));
