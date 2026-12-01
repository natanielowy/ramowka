require('dotenv').config();

const express = require('express');
const cors = require('cors');
const youtubedl = require('yt-dlp-exec');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');

const app = express();
app.set('trust proxy', 1);
const PORT = 3010;
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error('Brak JWT_SECRET lub jest za krótki. Ustaw losowy sekret o długości co najmniej 32 znaków.');
  process.exit(1);
}

const allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean);
app.use(cors({
  origin: allowedOrigins.includes('*') ? '*' : (allowedOrigins.length ? allowedOrigins : true),
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json({ limit: '1mb' }));
app.use('/downloads', express.static(require('path').join(__dirname, '../appfiles')));

const dbPool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
  queueLimit: 0,
  charset: 'utf8mb4'
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Zbyt wiele prób. Spróbuj ponownie za 15 minut.' }
});

function sendServerError(res, label, err) {
  console.error(`[${label}]`, err);
  return res.status(500).json({ error: 'Wystąpił błąd serwera.' });
}
function validUsername(username) {
  return typeof username === 'string' && /^[\p{L}\p{N}_.-]{3,32}$/u.test(username.trim());
}
function validPassword(password) {
  return typeof password === 'string' && password.length >= 8 && password.length <= 128;
}
function signToken(user) {
  return jwt.sign({ username: user.username }, JWT_SECRET, {
    subject: String(user.id), expiresIn: '7d', issuer: 'vibefy-api'
  });
}
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return res.status(401).json({ error: 'Wymagane jest zalogowanie.' });
  try {
    const payload = jwt.verify(match[1], JWT_SECRET, { issuer: 'vibefy-api' });
    const userId = Number(payload.sub);
    if (!Number.isSafeInteger(userId) || userId <= 0) return res.status(401).json({ error: 'Nieprawidłowy token.' });
    req.user = { id: userId, username: payload.username };
    next();
  } catch {
    return res.status(401).json({ error: 'Sesja wygasła lub token jest nieprawidłowy.' });
  }
}
function parseTracks(value) {
  if (!value) return [];
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}
function mapPlaylist(row) {
  return {
    id: row.id, userId: row.user_id, name: row.name, privacy: row.privacy,
    shareToken: row.share_token, tracks: parseTracks(row.tracks), createdAt: row.created_at
  };
}
function validatePlaylistInput({ name, privacy, tracks }) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) return 'Nazwa playlisty musi mieć od 1 do 100 znaków.';
  if (privacy !== undefined && !['public', 'private'].includes(privacy)) return 'Nieprawidłowe ustawienie prywatności.';
  if (tracks !== undefined && (!Array.isArray(tracks) || tracks.length > 500)) return 'Lista utworów jest nieprawidłowa lub zbyt długa.';
  return null;
}

async function initDatabase() {
  const connection = await dbPool.getConnection();
  try {
    await connection.execute(`CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(255) UNIQUE NOT NULL,
      password_hash VARCHAR(255) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

    const [userColumns] = await connection.execute('SHOW COLUMNS FROM users');
    const hasPasswordHash = userColumns.some(c => c.Field === 'password_hash');
    const hasLegacyPassword = userColumns.some(c => c.Field === 'password');
    if (!hasPasswordHash) await connection.execute('ALTER TABLE users ADD COLUMN password_hash VARCHAR(255) NULL');
    if (hasLegacyPassword) await connection.execute('ALTER TABLE users MODIFY password VARCHAR(255) NULL');
    else await connection.execute('ALTER TABLE users ADD COLUMN password VARCHAR(255) NULL');

    await connection.execute(`CREATE TABLE IF NOT EXISTS playlists (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      name VARCHAR(255) NOT NULL,
      privacy ENUM('public', 'private') DEFAULT 'private',
      share_token VARCHAR(80) UNIQUE,
      tracks LONGTEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    const [playlistColumns] = await connection.execute('SHOW COLUMNS FROM playlists');
    if (!playlistColumns.some(c => c.Field === 'created_at')) {
      await connection.execute('ALTER TABLE playlists ADD COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');
      console.log('Migracja playlists: dodano brakującą kolumnę created_at.');
    }

    // Jeden rekord oznacza jedną sesję odtwarzania konkretnego utworu.
    // Kolejne raporty z aplikacji aktualizują czas, nie tworzą kolejnych odtworzeń.
    await connection.execute(`CREATE TABLE IF NOT EXISTS listening_history (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      session_id VARCHAR(80) NOT NULL,
      track_id VARCHAR(32) NOT NULL,
      title VARCHAR(500) NOT NULL,
      artist VARCHAR(500) NOT NULL,
      thumb TEXT NULL,
      duration_seconds INT NOT NULL DEFAULT 0,
      listened_seconds INT NOT NULL DEFAULT 0,
      qualified TINYINT(1) NOT NULL DEFAULT 0,
      played_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_user_session (user_id, session_id),
      KEY idx_user_played (user_id, played_at),
      KEY idx_user_track (user_id, track_id),
      CONSTRAINT fk_listening_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    console.log('Połączono z MariaDB; tabele są gotowe.');
  } finally { connection.release(); }
}

// Rejestracja
app.post('/api/auth/register', authLimiter, async (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const { password } = req.body;
  if (!validUsername(username)) return res.status(400).json({ error: 'Nazwa użytkownika musi mieć 3–32 znaki (litery, cyfry, _, . lub -).' });
  if (!validPassword(password)) return res.status(400).json({ error: 'Hasło musi mieć od 8 do 128 znaków.' });
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await dbPool.execute('INSERT INTO users (username, password_hash) VALUES (?, ?)', [username, passwordHash]);
    const user = { id: result.insertId, username };
    return res.status(201).json({ success: true, token: signToken(user), user });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Użytkownik o takiej nazwie już istnieje.' });
    return sendServerError(res, 'register', err);
  }
});

// Logowanie + jednorazowa migracja starych haseł zapisanych jawnie.
app.post('/api/auth/login', authLimiter, async (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const { password } = req.body;
  if (!username || typeof password !== 'string' || !password) return res.status(400).json({ error: 'Podaj nazwę użytkownika i hasło.' });
  try {
    const [rows] = await dbPool.execute('SELECT id, username, password_hash, password FROM users WHERE username = ? LIMIT 1', [username]);
    if (!rows.length) return res.status(401).json({ error: 'Nieprawidłowa nazwa użytkownika lub hasło.' });
    const account = rows[0];
    let passwordIsValid = false;
    if (account.password_hash) passwordIsValid = await bcrypt.compare(password, account.password_hash);
    else if (account.password !== null && account.password !== undefined) {
      passwordIsValid = password === account.password;
      if (passwordIsValid) {
        const passwordHash = await bcrypt.hash(password, 12);
        await dbPool.execute('UPDATE users SET password_hash = ?, password = NULL WHERE id = ?', [passwordHash, account.id]);
      }
    }
    if (!passwordIsValid) return res.status(401).json({ error: 'Nieprawidłowa nazwa użytkownika lub hasło.' });
    const user = { id: account.id, username: account.username };
    return res.json({ success: true, token: signToken(user), user });
  } catch (err) { return sendServerError(res, 'login', err); }
});
app.get('/api/auth/me', requireAuth, (req, res) => res.json({ success: true, user: req.user }));

// Playlisty użytkownika
app.get('/api/playlists', requireAuth, async (req, res) => {
  try {
    const [rows] = await dbPool.execute('SELECT id, user_id, name, privacy, share_token, tracks, created_at FROM playlists WHERE user_id = ? ORDER BY id DESC', [req.user.id]);
    res.json({ success: true, playlists: rows.map(mapPlaylist) });
  } catch (err) { sendServerError(res, 'get playlists', err); }
});
app.post('/api/playlists', requireAuth, async (req, res) => {
  const { name, privacy, tracks } = req.body;
  const validationError = validatePlaylistInput({ name, privacy, tracks });
  if (validationError) return res.status(400).json({ error: validationError });
  try {
    const shareToken = `pl_${crypto.randomBytes(18).toString('hex')}`;
    const [result] = await dbPool.execute('INSERT INTO playlists (user_id, name, privacy, tracks, share_token) VALUES (?, ?, ?, ?, ?)', [req.user.id, name.trim(), privacy || 'private', JSON.stringify(tracks || []), shareToken]);
    res.status(201).json({ success: true, id: result.insertId, shareToken });
  } catch (err) { sendServerError(res, 'create playlist', err); }
});
app.put('/api/playlists/:id', requireAuth, async (req, res) => {
  const playlistId = Number(req.params.id);
  if (!Number.isSafeInteger(playlistId) || playlistId <= 0) return res.status(400).json({ error: 'Nieprawidłowe ID playlisty.' });
  try {
    const [rows] = await dbPool.execute('SELECT id, name, privacy, tracks FROM playlists WHERE id = ? AND user_id = ? LIMIT 1', [playlistId, req.user.id]);
    if (!rows.length) return res.status(404).json({ error: 'Nie znaleziono playlisty.' });
    const current = rows[0];
    const next = {
      name: req.body.name !== undefined ? req.body.name : current.name,
      privacy: req.body.privacy !== undefined ? req.body.privacy : current.privacy,
      tracks: req.body.tracks !== undefined ? req.body.tracks : parseTracks(current.tracks)
    };
    const validationError = validatePlaylistInput(next);
    if (validationError) return res.status(400).json({ error: validationError });
    await dbPool.execute('UPDATE playlists SET name = ?, privacy = ?, tracks = ? WHERE id = ? AND user_id = ?', [next.name.trim(), next.privacy, JSON.stringify(next.tracks), playlistId, req.user.id]);
    res.json({ success: true });
  } catch (err) { sendServerError(res, 'update playlist', err); }
});
app.delete('/api/playlists/:id', requireAuth, async (req, res) => {
  const playlistId = Number(req.params.id);
  if (!Number.isSafeInteger(playlistId) || playlistId <= 0) return res.status(400).json({ error: 'Nieprawidłowe ID playlisty.' });
  try {
    const [result] = await dbPool.execute('DELETE FROM playlists WHERE id = ? AND user_id = ?', [playlistId, req.user.id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Nie znaleziono playlisty.' });
    res.json({ success: true });
  } catch (err) { sendServerError(res, 'delete playlist', err); }
});
app.get('/api/playlists/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (!q) return res.status(400).json({ error: 'Podaj frazę lub token playlisty.' });
  try {
    const [rows] = await dbPool.execute(`SELECT id, user_id, name, privacy, share_token, tracks, created_at FROM playlists WHERE share_token = ? OR (privacy = 'public' AND name LIKE ?) ORDER BY id DESC LIMIT 50`, [q, `%${q}%`]);
    res.json({ success: true, playlists: rows.map(mapPlaylist) });
  } catch (err) { sendServerError(res, 'search playlists', err); }
});

// Zapis postępu odsłuchu. Token JWT ustala właściciela danych — user_id nie jest przyjmowane od klienta.
app.post('/api/stats/progress', requireAuth, async (req, res) => {
  const body = req.body || {};
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.slice(0, 80) : '';
  const trackId = typeof body.trackId === 'string' ? body.trackId : '';
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 500) : '';
  const artist = typeof body.artist === 'string' ? body.artist.trim().slice(0, 500) : '';
  const thumb = typeof body.thumb === 'string' ? body.thumb.slice(0, 2000) : '';
  const durationSeconds = Math.max(0, Math.min(86400, Math.floor(Number(body.durationSeconds) || 0)));
  const listenedSeconds = Math.max(0, Math.min(120, Math.floor(Number(body.listenedSeconds) || 0)));
  const qualified = body.qualified === true ? 1 : 0;
  if (!/^[A-Za-z0-9_-]{11}$/.test(trackId) || !sessionId || !title || !artist || listenedSeconds < 1) {
    return res.status(400).json({ error: 'Nieprawidłowe dane odsłuchu.' });
  }
  try {
    await dbPool.execute(`INSERT INTO listening_history
      (user_id, session_id, track_id, title, artist, thumb, duration_seconds, listened_seconds, qualified)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        listened_seconds = LEAST(86400, listened_seconds + VALUES(listened_seconds)),
        duration_seconds = GREATEST(duration_seconds, VALUES(duration_seconds)),
        title = VALUES(title), artist = VALUES(artist), thumb = VALUES(thumb),
        qualified = GREATEST(qualified, VALUES(qualified))`,
    [req.user.id, sessionId, trackId, title, artist, thumb, durationSeconds, listenedSeconds, qualified]);
    res.json({ success: true });
  } catch (err) { sendServerError(res, 'save listening progress', err); }
});

// Statystyki konta. Odtworzenie liczy się do TOP po osiągnięciu 30 sekund.
app.get('/api/stats/overview', requireAuth, async (req, res) => {
  try {
    const [totalsRows] = await dbPool.execute(`SELECT
      COALESCE(SUM(listened_seconds), 0) AS listenedSeconds,
      COALESCE(SUM(qualified), 0) AS qualifiedPlays,
      COUNT(*) AS sessions
      FROM listening_history WHERE user_id = ?`, [req.user.id]);
    const [topTracks] = await dbPool.execute(`SELECT track_id AS trackId, title, artist, thumb,
      SUM(qualified) AS plays, SUM(listened_seconds) AS listenedSeconds
      FROM listening_history WHERE user_id = ?
      GROUP BY track_id, title, artist, thumb
      HAVING SUM(qualified) > 0
      ORDER BY plays DESC, listenedSeconds DESC LIMIT 10`, [req.user.id]);
    const [topArtists] = await dbPool.execute(`SELECT artist, SUM(qualified) AS plays,
      SUM(listened_seconds) AS listenedSeconds
      FROM listening_history WHERE user_id = ?
      GROUP BY artist HAVING SUM(qualified) > 0
      ORDER BY plays DESC, listenedSeconds DESC LIMIT 5`, [req.user.id]);
    const [yearRows] = await dbPool.execute(`SELECT YEAR(played_at) AS year,
      COALESCE(SUM(listened_seconds), 0) AS listenedSeconds,
      COALESCE(SUM(qualified), 0) AS qualifiedPlays
      FROM listening_history WHERE user_id = ? GROUP BY YEAR(played_at) ORDER BY year DESC LIMIT 5`, [req.user.id]);
    const currentYear = new Date().getFullYear();
    const [monthlyRows] = await dbPool.execute(`SELECT MONTH(played_at) AS month,
      COALESCE(SUM(listened_seconds), 0) AS listenedSeconds,
      COALESCE(SUM(qualified), 0) AS qualifiedPlays
      FROM listening_history WHERE user_id = ? AND YEAR(played_at) = ?
      GROUP BY MONTH(played_at) ORDER BY month`, [req.user.id, currentYear]);
    const [activeDayRows] = await dbPool.execute(`SELECT DATE(played_at) AS day,
      SUM(listened_seconds) AS listenedSeconds,
      SUM(qualified) AS qualifiedPlays
      FROM listening_history WHERE user_id = ?
      GROUP BY DATE(played_at) ORDER BY listenedSeconds DESC LIMIT 1`, [req.user.id]);
    const [activeHourRows] = await dbPool.execute(`SELECT HOUR(played_at) AS hour,
      SUM(listened_seconds) AS listenedSeconds
      FROM listening_history WHERE user_id = ?
      GROUP BY HOUR(played_at) ORDER BY listenedSeconds DESC LIMIT 1`, [req.user.id]);
    res.json({
      success: true,
      totals: {
        listenedSeconds: Number(totalsRows[0]?.listenedSeconds || 0),
        qualifiedPlays: Number(totalsRows[0]?.qualifiedPlays || 0),
        sessions: Number(totalsRows[0]?.sessions || 0)
      },
      topTracks: topTracks.map(row => ({ ...row, plays: Number(row.plays), listenedSeconds: Number(row.listenedSeconds) })),
      topArtists: topArtists.map(row => ({ ...row, plays: Number(row.plays), listenedSeconds: Number(row.listenedSeconds) })),
      years: yearRows.map(row => ({ year: Number(row.year), listenedSeconds: Number(row.listenedSeconds), qualifiedPlays: Number(row.qualifiedPlays) })),
      monthlyActivity: monthlyRows.map(row => ({ month: Number(row.month), listenedSeconds: Number(row.listenedSeconds), qualifiedPlays: Number(row.qualifiedPlays) })),
      mostActiveDay: activeDayRows[0] ? { day: activeDayRows[0].day, listenedSeconds: Number(activeDayRows[0].listenedSeconds), qualifiedPlays: Number(activeDayRows[0].qualifiedPlays) } : null,
      mostActiveHour: activeHourRows[0] ? { hour: Number(activeHourRows[0].hour), listenedSeconds: Number(activeHourRows[0].listenedSeconds) } : null
    });
  } catch (err) { sendServerError(res, 'get listening stats', err); }
});

// Wyszukiwanie muzyki
let youtubeClient = null;
app.get('/api/search', async (req, res) => {
  const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
  if (!query) return res.status(400).json({ error: 'Podaj frazę wyszukiwania.' });
  try {
    let items = [];
    if (/^https?:\/\//i.test(query)) {
      const output = await youtubedl(query, { dumpSingleJson: true, noCheckCertificates: true, noWarnings: true, preferFreeFormats: true });
      items = Array.isArray(output?.entries) ? output.entries : (output ? [output] : []);
    } else {
      if (!youtubeClient) {
        const { Innertube } = await import('youtubei.js');
        youtubeClient = await Innertube.create({ lang: 'pl', location: 'PL' });
      }
      const results = await youtubeClient.search(query);
      items = (results.videos || []).map(video => ({
        title: typeof video.title === 'string' ? video.title : video.title?.text || 'Nieznany tytuł',
        uploader: video.author?.name || 'Nieznany wykonawca', id: video.id,
        thumbnail: video.thumbnails?.[0]?.url || '', durationSeconds: Number(video.duration?.seconds || 0)
      }));
    }
    const junkPatterns = [
      /\b(vlog|gameplay|podcast|review|recenzja|poradnik|tutorial)\b/i,
      /\b(how to|how do i|reaction|reacts|wywiad|interview)\b/i,
      /\b(full movie|whole movie|making of|behind the scenes)\b/i,
      /\b(transmisja na żywo|livestream|live stream)\b/i,
      /\b(składanka|compilation)\b/i
    ];
    const filtered = items.filter(item => {
      const title = String(item.title || '').trim();
      return Boolean(item.id && title) && !junkPatterns.some(pattern => pattern.test(title));
    }).map(item => ({
      title: item.title || 'Nieznany tytuł', artist: item.uploader || item.channel || 'Nieznany wykonawca',
      id: item.id, url: item.id ? `https://www.youtube.com/watch?v=${item.id}` : '',
      thumb: item.thumbnail || item.thumbnails?.[0]?.url || '',
      durationSeconds: Number(item.durationSeconds || item.duration || 0)
    })).filter(item => item.id);
    res.json(filtered);
  } catch (err) { sendServerError(res, 'music search', err); }
});

// Teksty utworów z LRCLIB
app.get('/api/lyrics', async (req, res) => {
  const title = typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 200) : '';
  const artist = typeof req.query.artist === 'string' ? req.query.artist.trim().slice(0, 200) : '';
  const duration = Number(req.query.duration);
  if (!title || !artist) return res.status(400).json({ error: 'Podaj tytuł i wykonawcę utworu.' });
  try {
    const params = new URLSearchParams({ track_name: title, artist_name: artist });
    const response = await fetch(`https://lrclib.net/api/search?${params.toString()}`, {
      headers: { 'User-Agent': 'Vibefy/1.0 (music player)' }, signal: AbortSignal.timeout(12000)
    });
    if (response.status === 404) return res.status(404).json({ error: 'Nie znaleziono tekstu tego utworu.' });
    if (response.status === 429) {
      res.set('Retry-After', response.headers.get('Retry-After') || '30');
      return res.status(429).json({ error: 'Serwis tekstów ograniczył liczbę zapytań. Spróbuj za chwilę.' });
    }
    if (!response.ok) throw new Error(`LRCLIB zwrócił HTTP ${response.status}`);
    const records = await response.json();
    if (!Array.isArray(records) || !records.length) return res.status(404).json({ error: 'Nie znaleziono tekstu tego utworu.' });
    const norm = value => String(value || '').toLocaleLowerCase('pl').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const wantedTitle = norm(title), wantedArtist = norm(artist);
    const ranked = records.map(record => {
      const recordTitle = norm(record.trackName || record.name), recordArtist = norm(record.artistName);
      let score = (recordTitle === wantedTitle ? 100 : recordTitle.includes(wantedTitle) || wantedTitle.includes(recordTitle) ? 45 : 0)
        + (recordArtist === wantedArtist ? 100 : recordArtist.includes(wantedArtist) || wantedArtist.includes(recordArtist) ? 45 : 0);
      if (Number.isFinite(duration) && duration > 0 && Number(record.duration) > 0) score += Math.max(0, 30 - Math.abs(Number(record.duration) - duration) * 3);
      return { record, score };
    }).sort((a, b) => b.score - a.score);
    const best = ranked[0];
    if (!best || best.score < 90) return res.status(404).json({ error: 'Nie znaleziono wystarczająco dobrego dopasowania tekstu.' });
    return res.json({
      trackName: best.record.trackName || best.record.name || title,
      artistName: best.record.artistName || artist,
      duration: best.record.duration || null, instrumental: Boolean(best.record.instrumental),
      plainLyrics: best.record.plainLyrics || null, syncedLyrics: best.record.syncedLyrics || null
    });
  } catch (err) {
    if (err.name === 'TimeoutError') return res.status(504).json({ error: 'Serwis tekstów nie odpowiedział na czas.' });
    sendServerError(res, 'lyrics lookup', err);
  }
});

// Przekierowanie do adresu strumienia audio
app.get('/api/stream', async (req, res) => {
  const id = typeof req.query.id === 'string' ? req.query.id : '';
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return res.status(400).json({ error: 'Nieprawidłowe ID utworu.' });
  try {
    const output = await youtubedl(`https://www.youtube.com/watch?v=${id}`, {
      dumpSingleJson: true, noCheckCertificates: true, noWarnings: true, format: 'ba[ext=m4a]/bestaudio/best'
    });
    if (output?.url) return res.redirect(302, output.url);
    return res.status(404).json({ error: 'Nie znaleziono strumienia.' });
  } catch (err) { sendServerError(res, 'audio stream', err); }
});

app.get('/api/health', (req, res) => res.json({ success: true, service: 'Vibefy API' }));

async function start() {
  try {
    await initDatabase();
    app.listen(PORT, '0.0.0.0', () => console.log(`Vibefy API działa na porcie ${PORT}`));
  } catch (err) {
    console.error('Nie udało się uruchomić serwera:', err);
    process.exit(1);
  }
}
start();