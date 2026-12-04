// QuizVerse - Server + SQLite database
// Zero dependencies: uses Node's built-in `node:sqlite` (Node 22.13+).
// Run with:  node server.js   (or: npm start)

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "data", "quizverse.db");

// ---------- Database setup ----------
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);

db.exec(`
    CREATE TABLE IF NOT EXISTS questions (
        id       INTEGER PRIMARY KEY AUTOINCREMENT,
        question TEXT NOT NULL,
        options  TEXT NOT NULL,      -- JSON array of option strings
        answer   TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scores (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        player     TEXT NOT NULL,
        score      INTEGER NOT NULL,
        total      INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
`);

// Seed the original 10 questions the first time (only if the table is empty)
const seedQuestions = [
    ["Which language is used to create the structure of a website?", ["Python", "HTML", "C++", "Java"], "HTML"],
    ["Which language is used to style a website?", ["CSS", "C", "Python", "SQL"], "CSS"],
    ["What does CPU stand for?", ["Central Processing Unit", "Computer Personal Unit", "Central Program Utility", "Control Processing User"], "Central Processing Unit"],
    ["Which company developed Java?", ["Microsoft", "Google", "Sun Microsystems", "Apple"], "Sun Microsystems"],
    ["Which symbol is used for comments in JavaScript?", ["<!-- -->", "//", "##", "**"], "//"],
    ["Which one is a programming language?", ["HTML", "CSS", "Java", "HTTP"], "Java"],
    ["What does RAM stand for?", ["Read Access Memory", "Random Access Memory", "Run Access Module", "Rapid Action Machine"], "Random Access Memory"],
    ["Which data type stores true or false?", ["String", "Integer", "Boolean", "Float"], "Boolean"],
    ["Which HTML tag creates a paragraph?", ["<h1>", "<p>", "<div>", "<img>"], "<p>"],
    ["Which operator checks strict equality in JavaScript?", ["=", "==", "===", "!="], "==="]
];

const { count } = db.prepare("SELECT COUNT(*) AS count FROM questions").get();
if (count === 0) {
    const insert = db.prepare("INSERT INTO questions (question, options, answer) VALUES (?, ?, ?)");
    db.exec("BEGIN");
    for (const [q, options, answer] of seedQuestions) {
        insert.run(q, JSON.stringify(options), answer);
    }
    db.exec("COMMIT");
    console.log("Database seeded with " + seedQuestions.length + " questions.");
}

// Prepared statements
const stmtAllQuestions = db.prepare("SELECT id, question, options FROM questions ORDER BY id");
const stmtQuestionById = db.prepare("SELECT id, answer FROM questions WHERE id = ?");
const stmtInsertScore = db.prepare("INSERT INTO scores (player, score, total) VALUES (?, ?, ?)");
const stmtLeaderboard = db.prepare(`
    SELECT player, score, total, created_at
    FROM scores
    ORDER BY (CAST(score AS REAL) / total) DESC, score DESC, created_at ASC
    LIMIT 10
`);

// ---------- Helpers ----------
function sendJson(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body)
    });
    res.end(body);
}

function readJsonBody(req) {
    return new Promise(function (resolve, reject) {
        let raw = "";
        req.on("data", function (chunk) {
            raw += chunk;
            if (raw.length > 100 * 1024) {   // 100 KB limit
                reject(new Error("Body too large"));
                req.destroy();
            }
        });
        req.on("end", function () {
            try {
                resolve(raw ? JSON.parse(raw) : {});
            } catch (err) {
                reject(new Error("Invalid JSON"));
            }
        });
        req.on("error", reject);
    });
}

const MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon"
};

function serveStatic(req, res, pathname) {
    const relative = pathname === "/" ? "/index.html" : pathname;
    const filePath = path.normalize(path.join(PUBLIC_DIR, relative));

    // Block path traversal (e.g. /../server.js)
    if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
        res.writeHead(403);
        return res.end("Forbidden");
    }

    fs.readFile(filePath, function (err, content) {
        if (err) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            return res.end("Not found");
        }
        const type = MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
        res.writeHead(200, { "Content-Type": type });
        res.end(content);
    });
}

// ---------- API routes ----------
async function handleApi(req, res, pathname) {
    // GET /api/questions  -> all questions (WITHOUT answers)
    if (req.method === "GET" && pathname === "/api/questions") {
        const rows = stmtAllQuestions.all();
        return sendJson(res, 200, rows.map(function (r) {
            return { id: r.id, question: r.question, options: JSON.parse(r.options) };
        }));
    }

    // POST /api/check  { questionId, answer } -> { correct, correctAnswer }
    if (req.method === "POST" && pathname === "/api/check") {
        const body = await readJsonBody(req);
        const row = stmtQuestionById.get(Number(body.questionId));
        if (!row) return sendJson(res, 404, { error: "Question not found" });
        return sendJson(res, 200, {
            correct: body.answer === row.answer,
            correctAnswer: row.answer
        });
    }

    // POST /api/scores  { player, answers: [{ questionId, answer }] }
    // The score is calculated here on the server, so it can't be faked from the browser.
    if (req.method === "POST" && pathname === "/api/scores") {
        const body = await readJsonBody(req);
        const player = String(body.player || "").trim().slice(0, 20) || "Anonymous";
        const answers = Array.isArray(body.answers) ? body.answers : [];
        const total = stmtAllQuestions.all().length;

        // Count each question only once
        const seen = new Set();
        let score = 0;
        for (const a of answers) {
            const id = Number(a.questionId);
            if (seen.has(id)) continue;
            seen.add(id);
            const row = stmtQuestionById.get(id);
            if (row && a.answer === row.answer) score++;
        }

        stmtInsertScore.run(player, score, total);
        return sendJson(res, 201, { player, score, total });
    }

    // GET /api/leaderboard -> top 10 scores
    if (req.method === "GET" && pathname === "/api/leaderboard") {
        return sendJson(res, 200, stmtLeaderboard.all());
    }

    return sendJson(res, 404, { error: "Unknown API route" });
}

// ---------- Server ----------
const server = http.createServer(async function (req, res) {
    const { pathname } = new URL(req.url, "http://localhost");

    try {
        if (pathname.startsWith("/api/")) {
            await handleApi(req, res, pathname);
        } else if (req.method === "GET" || req.method === "HEAD") {
            serveStatic(req, res, decodeURIComponent(pathname));
        } else {
            res.writeHead(405);
            res.end("Method not allowed");
        }
    } catch (err) {
        console.error(err);
        sendJson(res, 400, { error: err.message || "Bad request" });
    }
});

server.listen(PORT, function () {
    console.log("QuizVerse running at http://localhost:" + PORT);
});
