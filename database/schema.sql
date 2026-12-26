-- WARNING: re-running this resets the movie_booking database
DROP DATABASE IF EXISTS movie_booking;
CREATE DATABASE movie_booking;
USE movie_booking;

CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  email VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(200) NOT NULL
);
CREATE TABLE sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  expires_at DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE TABLE movies (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(120) NOT NULL,
  show_time DATETIME NOT NULL,
  genre VARCHAR(30) NOT NULL,
  language VARCHAR(30) NOT NULL,
  duration_min INT NOT NULL,
  description VARCHAR(200) NOT NULL
);
CREATE TABLE bookings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  movie_id INT NOT NULL,
  idempotency_key VARCHAR(64) NOT NULL,
  ticket_price DECIMAL(10,2) NOT NULL DEFAULT 0,
  discount DECIMAL(10,2) NOT NULL DEFAULT 0,
  total_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  status ENUM('CONFIRMED','CANCELLED') NOT NULL DEFAULT 'CONFIRMED',
  booking_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, idempotency_key),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (movie_id) REFERENCES movies(id)
) AUTO_INCREMENT = 1001;
CREATE TABLE seats (
  id INT AUTO_INCREMENT PRIMARY KEY,
  movie_id INT NOT NULL,
  seat_no VARCHAR(3) NOT NULL,
  booking_id INT NULL,               -- NULL means available
  UNIQUE (movie_id, seat_no),
  FOREIGN KEY (movie_id) REFERENCES movies(id),
  FOREIGN KEY (booking_id) REFERENCES bookings(id)
);
-- history: keeps the seats of a booking even after cancellation
CREATE TABLE booking_seats (
  booking_id INT NOT NULL,
  seat_id INT NOT NULL,
  PRIMARY KEY (booking_id, seat_id),
  FOREIGN KEY (booking_id) REFERENCES bookings(id),
  FOREIGN KEY (seat_id) REFERENCES seats(id)
);

-- demo password for both users: demo1234
INSERT INTO users (name,email,password_hash) VALUES
  ('Rahul','rahul@example.com','a1f3c9d27b6e4c10:1a2b94a02b5c431edf2161a455fb68317368403d02e6657691b87ed01ada6a6ace0153e73ef20291c78b500719d3a738b88c906966e57029cb1732d034ef9653'),
  ('Priya','priya@example.com','7e2b91c4d8a05f36:cee5dc1ae85d99dfbf0e955b5ea0703d3b99300ebd9a14dba138f24b27666b5382301bd3c57110134c571bcacec016c701301752de9a1ba3e018dc126e91be5d');
INSERT INTO movies (title,show_time,genre,language,duration_min,description) VALUES
  ('Devara', TIMESTAMP(CURDATE() + INTERVAL 1 DAY, '18:00:00'), 'Action', 'Telugu', 176, 'A fearless man of the sea turns against the smuggling his own people depend on.'),
  ('Kalki 2898 AD', TIMESTAMP(CURDATE() + INTERVAL 2 DAY, '21:00:00'), 'Sci-fi', 'Telugu', 181, 'In a ruined future, myth and machines collide over an unborn child.'),
  ('Pushpa 2', TIMESTAMP(CURDATE() + INTERVAL 3 DAY, '14:30:00'), 'Action', 'Telugu', 200, 'Pushpa’s smuggling empire grows, and so do the enemies who want it.'),
  ('RRR', NOW() - INTERVAL 1 HOUR, 'Drama', 'Telugu', 182, 'Two revolutionaries form a fierce friendship in 1920s India.'),
  ('Hanu-Man', TIMESTAMP(CURDATE() + INTERVAL 4 DAY, '11:00:00'), 'Fantasy', 'Telugu', 158, 'A village youngster gains extraordinary powers and must protect his home.'),
  ('Sita Ramam', TIMESTAMP(CURDATE() + INTERVAL 5 DAY, '19:15:00'), 'Romance', 'Telugu', 163, 'An old letter leads to the love story of a soldier and a mysterious woman.');
INSERT INTO seats (movie_id, seat_no)
SELECT m.id, CONCAT(r.l, n.i) FROM movies m
CROSS JOIN (SELECT 'A' l UNION SELECT 'B' UNION SELECT 'C' UNION SELECT 'D') r
CROSS JOIN (SELECT 1 i UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5) n;
