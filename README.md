# Movie Seat Reservation System
React (Vite), Node.js (Express), MySQL 8.

## Setup (Node 20.6+ and MySQL 8 required)
1. Database: `mysql -u root -p < database/schema.sql` (in PowerShell: `cmd /c "mysql -u root -p < database/schema.sql"`)
2. Backend: `cd backend`, copy `.env.example` to `.env`, set your password, then `npm install` and `npm start`
3. Frontend (second terminal): `cd frontend`, `npm install`, `npm run dev`, open http://localhost:5173

Show times are set relative to the day you run the script. Re-run it before a demo to reset data.

The home page features the next bookable show, then movies with title search and genre filters. Browsing needs no sign-in. Posters load from `frontend/public/posters/`. If you set up an earlier version, run the database script again.

## API
| Method | Path | Purpose |
|---|---|---|
| POST | /api/auth/register | Create an account |
| POST | /api/auth/login | Log in, get a token |
| POST | /api/auth/logout | End the session |
| GET | /api/movies | List movies |
| GET | /api/movies/:id/seats?status=available | Seats (omit status for all) |
| POST | /api/bookings | Reserve (needs Idempotency-Key header) |
| GET | /api/bookings/:id | Booking details |
| PATCH | /api/bookings/:id/cancel | Cancel |
| GET | /api/users/:id/bookings | A user's bookings |

## Testing
Import `postman/collection.json` and run the requests in order on a fresh database.
Concurrency: with the backend running, `npm run test:concurrency` (expect one 201 and one 409).

## How to explain it
- **Concurrent booking:** a transaction locks the seat rows with `SELECT ... FOR UPDATE`. The second user waits, then sees the seat is taken and gets 409.
- **Duplicate submission:** `UNIQUE(user_id, idempotency_key)`. A resend returns the original booking. The confirmation page only reads (GET), so refreshing it books nothing.
- **Cancellation:** one transaction marks CANCELLED and sets `seats.booking_id` to NULL. `booking_seats` keeps the history. A repeat cancel gets 409.
- **Rules:** ₹150 per seat, 15% off for 4+, maximum 6, no booking after show time. All enforced on the server.
- **Relationships:** user 1-N bookings, movie 1-N seats and bookings, booking N-N seats.

## Login
- Demo accounts: `rahul@example.com` or `priya@example.com`, password `demo1234`. Or create a new account.
- Passwords are stored as salted scrypt hashes and session tokens as SHA-256 hashes. Sessions last 1 day.
- Booking routes need `Authorization: Bearer <token>` and only show your own bookings.
- In Postman: run "Log in" first; it saves the token.
- Optional: SMTP settings in `.env` email booking confirmations.

## Home page image
Posters and the background are original SVG artwork. To use your own images (only ones you may use), add `frontend/public/posters/<movie id>.jpg` and `frontend/public/hero.jpg`.

## Screenshots to add in `screenshots/`
Movie list, seat layout (with selected and booked seats), confirmation, history, cancelled booking, Postman results.
