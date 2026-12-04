# QuizVerse (with SQLite database)

## Run
Needs Node.js 22.13 or newer (check with `node -v`). No `npm install` needed.

    node server.js        # or: npm start

Open http://localhost:3000

## What's stored in the database (data/quizverse.db)
- `questions` - all quiz questions (seeded automatically on first run)
- `scores`    - player name + score for every finished quiz

## Add a new question
Insert a row in the `questions` table (options is a JSON array):

    INSERT INTO questions (question, options, answer)
    VALUES ('Which tag makes a link?', '["<a>","<link>","<href>","<url>"]', '<a>');

(Use any SQLite viewer such as "DB Browser for SQLite", or add it to the seed list in server.js
before the first run.)

## API
- GET  /api/questions    - questions without answers
- POST /api/check        - { questionId, answer } -> { correct, correctAnswer }
- POST /api/scores       - { player, answers: [{questionId, answer}] } (score calculated on server)
- GET  /api/leaderboard  - top 10
