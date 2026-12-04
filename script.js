// QuizVerse - JavaScript
// Questions and scores now live in the SQLite database (see server.js)

// Get HTML Elements
const startBtn = document.getElementById("startBtn");
const playerNameInput = document.getElementById("playerName");
const quizBox = document.getElementById("quizBox");
const questionNumber = document.getElementById("questionNumber");
const questionText = document.getElementById("questionText");
const optionsContainer = document.getElementById("optionsContainer");
const nextBtn = document.getElementById("nextBtn");
const resultText = document.getElementById("resultText");
const leaderboardBody = document.getElementById("leaderboardBody");

// Quiz Variables
let questions = [];      // loaded from the database
let userAnswers = [];    // { questionId, answer }
let currentQuestion = 0;
let score = 0;
let answered = false;

// ---------- API helpers ----------
async function api(url, options) {
    const response = await fetch(url, options);
    if (!response.ok) {
        throw new Error("Request failed: " + response.status);
    }
    return response.json();
}

function postJson(url, data) {
    return api(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
    });
}

// ---------- Leaderboard ----------
async function loadLeaderboard() {
    try {
        const rows = await api("/api/leaderboard");

        leaderboardBody.innerHTML = "";

        if (rows.length === 0) {
            leaderboardBody.innerHTML =
                '<tr><td colspan="3">No scores yet. Be the first! 🚀</td></tr>';
            return;
        }

        rows.forEach(function (row, index) {
            const tr = document.createElement("tr");
            const medals = ["🥇", "🥈", "🥉"];

            // textContent (not innerHTML) so player names can't inject HTML
            [medals[index] || index + 1, row.player, row.score + " / " + row.total]
                .forEach(function (value) {
                    const td = document.createElement("td");
                    td.textContent = value;
                    tr.appendChild(td);
                });

            leaderboardBody.appendChild(tr);
        });
    } catch (err) {
        leaderboardBody.innerHTML =
            '<tr><td colspan="3">Could not load leaderboard.</td></tr>';
    }
}

// ---------- Start Quiz ----------
startBtn.addEventListener("click", async function () {
    startBtn.disabled = true;

    try {
        questions = await api("/api/questions");
    } catch (err) {
        resultText.textContent = "⚠️ Could not load questions. Is the server running?";
        quizBox.hidden = false;
        startBtn.disabled = false;
        return;
    }

    currentQuestion = 0;
    score = 0;
    userAnswers = [];

    quizBox.hidden = false;
    startBtn.hidden = true;
    startBtn.disabled = false;
    playerNameInput.hidden = true;
    resultText.textContent = "";

    showQuestion();
});

// ---------- Display Question ----------
function showQuestion() {
    answered = false;

    const current = questions[currentQuestion];

    questionNumber.textContent =
        "Question " + (currentQuestion + 1) + " of " + questions.length;

    questionText.textContent = current.question;

    optionsContainer.innerHTML = "";
    resultText.textContent = "";
    nextBtn.hidden = true;

    current.options.forEach(function (option) {
        const button = document.createElement("button");

        button.textContent = option;
        button.classList.add("option-button");

        button.addEventListener("click", function () {
            checkAnswer(button, option);
        });

        optionsContainer.appendChild(button);
    });
}

// ---------- Check Answer (verified by the server) ----------
async function checkAnswer(selectedButton, selectedOption) {
    if (answered) {
        return;
    }

    answered = true;

    const allOptions = optionsContainer.querySelectorAll("button");
    allOptions.forEach(function (button) {
        button.disabled = true;
    });

    const questionId = questions[currentQuestion].id;
    let result;

    try {
        result = await postJson("/api/check", {
            questionId: questionId,
            answer: selectedOption
        });
    } catch (err) {
        resultText.textContent = "⚠️ Could not check the answer. Please try again.";
        allOptions.forEach(function (button) {
            button.disabled = false;
        });
        answered = false;
        return;
    }

    userAnswers.push({ questionId: questionId, answer: selectedOption });

    allOptions.forEach(function (button) {
        if (button.textContent === result.correctAnswer) {
            button.classList.add("correct");
        }
    });

    if (result.correct) {
        score++;
        resultText.textContent = "🎉 Correct Answer!";
    } else {
        selectedButton.classList.add("incorrect");
        resultText.textContent =
            "❌ Incorrect! Correct answer: " + result.correctAnswer;
    }

    nextBtn.hidden = false;

    if (currentQuestion === questions.length - 1) {
        nextBtn.textContent = "See Final Score 🏆";
    } else {
        nextBtn.textContent = "Next Question →";
    }
}

// ---------- Next Question ----------
nextBtn.addEventListener("click", function () {
    currentQuestion++;

    if (currentQuestion < questions.length) {
        showQuestion();
    } else {
        showResult();
    }
});

// ---------- Final Result (saved to the database) ----------
async function showResult() {
    questionNumber.textContent = "Quiz Completed! 🎉";

    questionText.textContent =
        "You scored " + score + " out of " + questions.length + "!";

    optionsContainer.innerHTML = "";
    nextBtn.hidden = true;

    const percentage = (score / questions.length) * 100;

    if (percentage >= 80) {
        resultText.textContent = "🌟 Excellent! You're a Quiz Champion!";
    } else if (percentage >= 50) {
        resultText.textContent = "👏 Good job! Keep learning!";
    } else {
        resultText.textContent = "💪 Keep practising! You can do it!";
    }

    // Save the score in the database, then refresh the leaderboard
    try {
        await postJson("/api/scores", {
            player: playerNameInput.value,
            answers: userAnswers
        });
        await loadLeaderboard();
    } catch (err) {
        resultText.textContent += " (Score could not be saved.)";
    }

    startBtn.textContent = "Play Again 🔄";
    startBtn.hidden = false;
    playerNameInput.hidden = false;
}

// Load leaderboard when the page opens
loadLeaderboard();
