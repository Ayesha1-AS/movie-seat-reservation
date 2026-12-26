// Two users request the same seat at once: expect one 201 and one 409
import mysql from 'mysql2/promise';
import { createHash, randomBytes } from 'node:crypto';
const { DB_HOST, DB_USER, DB_PASSWORD, DB_NAME } = process.env;
const db = await mysql.createConnection({ host: DB_HOST, user: DB_USER, password: DB_PASSWORD, database: DB_NAME });
// temporary 5-minute sessions for the two seeded users
const tokens = {};
for (const id of [1, 2]) {
  tokens[id] = randomBytes(32).toString('hex');
  await db.query('INSERT INTO sessions VALUES (?,?,NOW() + INTERVAL 5 MINUTE)', [createHash('sha256').update(tokens[id]).digest('hex'), id]);
}
await db.end();
const api = 'http://localhost:5000/api';
const movies = await (await fetch(`${api}/movies`)).json();
const movie = movies.find(m => !m.started && m.available);
const [seat] = await (await fetch(`${api}/movies/${movie.id}/seats?status=available`)).json();
const book = userId => fetch(`${api}/bookings`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID(), Authorization: `Bearer ${tokens[userId]}` },
  body: JSON.stringify({ movieId: movie.id, seats: [seat.seat_no] })
}).then(async r => ({ userId, status: r.status, body: await r.json() }));
console.log(JSON.stringify(await Promise.all([book(1), book(2)]), null, 2));
