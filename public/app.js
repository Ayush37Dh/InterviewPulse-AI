const TOTAL_QUESTIONS = 5;
const FILLER_REGEX = /\b(um+|uh+|like|actually|basically|literally|you know|sort of|kind of)\b/gi;

// State
let selectedRole = "Frontend Developer";
let difficulty = "Fresher (0-1 yrs)";
let mode = "voice";
let resumeText = "";
let currentQuestionIndex = 0;
let currentQuestionText = "";
let transcriptHistory = [];
let timerInterval = null;
let elapsedSeconds = 0;
let totalFillers = 0;
let isRecording = false;
let recognition = null;

// DOM Elements
const screens = {
  setup: document.getElementById("setup-screen"),
  interview: document.getElementById("interview-screen"),
  scorecard: document.getElementById("scorecard-screen"),
};

const resumeFileInput = document.getElementById("resume-file");
const uploadBox = document.getElementById("upload-box");
const uploadLabel = document.getElementById("upload-label");
const uploadSub = document.getElementById("upload-sub");
const customRoleInput = document.getElementById("custom-role");
const jobDescInput = document.getElementById("job-desc");
const difficultySelect = document.getElementById("difficulty");
const modeSelect = document.getElementById("mode");
const startBtn = document.getElementById("start-btn");

const activeRoleLabel = document.getElementById("active-role-label");
const qCounter = document.getElementById("q-counter");
const timerEl = document.getElementById("timer");
const fillerCountEl = document.getElementById("filler-count");
const progressFill = document.getElementById("progress-fill");
const aiAvatar = document.getElementById("ai-avatar");
const aiStatus = document.getElementById("ai-status");
const questionBox = document.getElementById("question-box");
const replayBtn = document.getElementById("replay-btn");
const voiceControls = document.getElementById("voice-controls");
const micBtn = document.getElementById("mic-btn");
const micStatus = document.getElementById("mic-status");
const answerInput = document.getElementById("answer-input");
const submitAnswerBtn = document.getElementById("submit-answer-btn");
const quitBtn = document.getElementById("quit-btn");

const loader = document.getElementById("loader");
const loaderText = document.getElementById("loader-text");

// Role selection
document.querySelectorAll(".role-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".role-btn").forEach((b) => b.classList.remove("selected"));
    btn.classList.add("selected");
    selectedRole = btn.dataset.role;
    customRoleInput.value = "";
  });
});

// Resume PDF Upload
resumeFileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  uploadLabel.textContent = `⏳ Reading ${file.name}...`;
  const formData = new FormData();
  formData.append("file", file);

  try {
    const res = await fetch("/api/parse-resume", {
      method: "POST",
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Could not parse resume");

    resumeText = data.resume_text || "";
    uploadBox.classList.add("uploaded");
    uploadLabel.textContent = `✅ ${data.filename} loaded`;
    uploadSub.textContent = `${resumeText.length} characters extracted — questions will reflect your resume`;
  } catch (err) {
    resumeText = "";
    uploadBox.classList.remove("uploaded");
    uploadLabel.textContent = "📄 Click or drop your PDF resume here";
    uploadSub.textContent = "Text-based PDF • Extracted securely on the server";
    alert("Resume upload error: " + err.message);
  }
});

// Live filler-word counter
answerInput.addEventListener("input", updateLiveFillers);

function countFillers(text) {
  const matches = text.match(FILLER_REGEX);
  return matches ? matches.length : 0;
}

function updateLiveFillers() {
  const currentFillers = countFillers(answerInput.value);
  fillerCountEl.textContent = totalFillers + currentFillers;
}

// Speech Recognition
function initSpeechRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    micBtn.disabled = true;
    micStatus.textContent = "Voice not supported in this browser (use Chrome/Edge)";
    return;
  }

  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = "en-US";

  let finalTranscript = "";

  recognition.onstart = () => {
    isRecording = true;
    finalTranscript = answerInput.value ? answerInput.value + " " : "";
    micBtn.textContent = "⏹ Stop Speaking";
    micBtn.classList.add("recording");
    micStatus.textContent = "Listening...";
  };

  recognition.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (event.results[i].isFinal) {
        finalTranscript += event.results[i][0].transcript + " ";
      } else {
        interim += event.results[i][0].transcript;
      }
    }
    answerInput.value = (finalTranscript + interim).trim();
    updateLiveFillers();
  };

  recognition.onerror = (event) => {
    micStatus.textContent = `Mic error: ${event.error}`;
    stopRecording();
  };

  recognition.onend = () => {
    stopRecording();
  };
}

function stopRecording() {
  isRecording = false;
  if (recognition) {
    try { recognition.stop(); } catch (_) {}
  }
  micBtn.textContent = "🎤 Start Speaking";
  micBtn.classList.remove("recording");
  micStatus.textContent = "Mic ready";
}

micBtn.addEventListener("click", () => {
  if (!recognition) initSpeechRecognition();
  if (!recognition) return;

  if (isRecording) {
    stopRecording();
  } else {
    window.speechSynthesis.cancel();
    recognition.start();
  }
});

// Text-to-Speech
function speakText(text) {
  if (mode !== "voice" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 1.0;
  utterance.onstart = () => {
    aiAvatar.classList.add("speaking");
    aiStatus.textContent = "Speaking...";
  };
  utterance.onend = () => {
    aiAvatar.classList.remove("speaking");
    aiStatus.textContent = "Listening for your answer";
  };
  window.speechSynthesis.speak(utterance);
}

replayBtn.addEventListener("click", () => speakText(currentQuestionText));

// Helpers
function showScreen(name) {
  Object.values(screens).forEach((s) => s.classList.remove("active"));
  screens[name].classList.add("active");
}

function setLoading(show, text = "AI is thinking...") {
  loaderText.textContent = text;
  loader.classList.toggle("hidden", !show);
}

function formatTime(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

function startTimer() {
  elapsedSeconds = 0;
  timerEl.textContent = "00:00";
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    elapsedSeconds++;
    timerEl.textContent = formatTime(elapsedSeconds);
  }, 1000);
}

// Ask Next Question via Backend
async function askNextQuestion() {
  currentQuestionIndex++;
  qCounter.textContent = `${currentQuestionIndex} / ${TOTAL_QUESTIONS}`;
  progressFill.style.width = `${(currentQuestionIndex / TOTAL_QUESTIONS) * 100}%`;
  answerInput.value = "";
  submitAnswerBtn.textContent =
    currentQuestionIndex === TOTAL_QUESTIONS ? "Finish & Generate Scorecard →" : "Submit Answer →";

  setLoading(true, `Generating Question ${currentQuestionIndex}...`);
  try {
    const res = await fetch("/api/question", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: selectedRole,
        difficulty: difficulty,
        question_number: currentQuestionIndex,
        total_questions: TOTAL_QUESTIONS,
        resume_text: resumeText,
        job_description: jobDescInput.value.trim(),
        history: transcriptHistory,
      }),
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Failed to generate question");

    currentQuestionText = data.question;
    questionBox.textContent = currentQuestionText;
    aiStatus.textContent = "Waiting for your response";
    speakText(currentQuestionText);
  } catch (err) {
    alert("Server Error: " + err.message);
    showScreen("setup");
    clearInterval(timerInterval);
  } finally {
    setLoading(false);
  }
}

// Generate Final Scorecard via Backend
async function generateScorecard() {
  clearInterval(timerInterval);
  window.speechSynthesis.cancel();
  stopRecording();

  setLoading(true, "Analyzing responses & building your scorecard...");
  try {
    const res = await fetch("/api/evaluate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: selectedRole,
        difficulty: difficulty,
        total_fillers: totalFillers,
        resume_text: resumeText,
        job_description: jobDescInput.value.trim(),
        transcript: transcriptHistory,
      }),
    });

    const report = await res.json();
    if (!res.ok) throw new Error(report.detail || "Failed to evaluate interview");

    renderScorecard(report);
    showScreen("scorecard");
  } catch (err) {
    alert("Evaluation Error: " + err.message);
  } finally {
    setLoading(false);
  }
}

function renderScorecard(report) {
  document.getElementById("scorecard-meta").textContent = `${selectedRole} • ${difficulty}`;
  document.getElementById("overall-score").textContent = report.overallScore ?? 0;
  document.getElementById("verdict-badge").textContent = report.verdict || "Completed";

  document.getElementById("tech-score").textContent = `${report.technicalScore}/100`;
  document.getElementById("comm-score").textContent = `${report.communicationScore}/100`;
  document.getElementById("star-score").textContent = `${report.structureScore}/100`;

  document.getElementById("tech-bar").style.width = `${report.technicalScore}%`;
  document.getElementById("comm-bar").style.width = `${report.communicationScore}%`;
  document.getElementById("star-bar").style.width = `${report.structureScore}%`;

  document.getElementById("final-fillers").textContent = totalFillers;
  document.getElementById("final-time").textContent = formatTime(elapsedSeconds);

  const impList = document.getElementById("improvements-list");
  impList.innerHTML = "";
  (report.improvements || []).forEach((tip) => {
    const li = document.createElement("li");
    li.textContent = tip;
    impList.appendChild(li);
  });

  const qaList = document.getElementById("qa-review-list");
  qaList.innerHTML = "";
  (report.reviews || []).forEach((item, idx) => {
    const div = document.createElement("div");
    div.className = "qa-item";
    div.innerHTML = `
      <h4>Q${idx + 1}: ${item.question}</h4>
      <p><strong>Your Answer:</strong> ${item.userAnswer}</p>
      <p><strong>AI Feedback:</strong> ${item.feedback}</p>
      <p class="model-ans"><strong>Ideal Answer:</strong> ${item.modelAnswer}</p>
    `;
    qaList.appendChild(div);
  });
}

// Button Handlers
startBtn.addEventListener("click", () => {
  if (customRoleInput.value.trim()) {
    selectedRole = customRoleInput.value.trim();
  }
  difficulty = difficultySelect.value;
  mode = modeSelect.value;

  voiceControls.style.display = mode === "voice" ? "flex" : "none";
  replayBtn.style.display = mode === "voice" ? "inline-block" : "none";
  activeRoleLabel.textContent = selectedRole;

  currentQuestionIndex = 0;
  transcriptHistory = [];
  totalFillers = 0;
  fillerCountEl.textContent = "0";

  initSpeechRecognition();
  showScreen("interview");
  startTimer();
  askNextQuestion();
});

submitAnswerBtn.addEventListener("click", () => {
  const ans = answerInput.value.trim();
  if (!ans) {
    alert("Please speak or type an answer before submitting.");
    return;
  }
  stopRecording();
  window.speechSynthesis.cancel();

  totalFillers += countFillers(ans);
  fillerCountEl.textContent = totalFillers;

  transcriptHistory.push({
    question: currentQuestionText,
    answer: ans,
  });

  if (currentQuestionIndex >= TOTAL_QUESTIONS) {
    generateScorecard();
  } else {
    askNextQuestion();
  }
});

quitBtn.addEventListener("click", () => {
  stopRecording();
  window.speechSynthesis.cancel();
  clearInterval(timerInterval);
  showScreen("setup");
});

document.getElementById("download-pdf-btn").addEventListener("click", () => window.print());
document.getElementById("restart-btn").addEventListener("click", () => showScreen("setup"));
const QA_BANK = {
  frontend: [
    {
      tag: "State & Rendering",
      q: "How do you prevent unnecessary re-renders or UI lag in a frontend app?",
      a: "I profile components first, memoize expensive derived values or callbacks where helpful, keep state close to where it is used, and debounce rapid user inputs like search boxes."
    },
    {
      tag: "API Resilience",
      q: "How do you handle loading, empty, and error states when fetching data from an API?",
      a: "I track explicit loading and error states around async calls, render skeleton placeholders while data loads, and show clear retry options when a request fails."
    }
  ],
  ai: [
    {
      tag: "Structured Outputs",
      q: "How do you make sure an LLM returns reliable structured data for your application?",
      a: "I enforce a strict output schema on the backend, validate responses with a schema parser before sending them to the UI, and include fallback handling if a model times out."
    },
    {
      tag: "Document Parsing",
      q: "What challenges come up when extracting text from uploaded PDFs for AI workflows?",
      a: "Multi-column layouts, scanned image PDFs without text layers, and long documents exceeding token limits—so I validate extracted text, handle empty pages gracefully, and cap context size."
    }
  ],
  behavioral: [
    {
      tag: "STAR • Problem Solving",
      q: "Tell me about a time a feature broke right before a demo or release.",
      a: "Situation/Task: A key flow failed shortly before demo time. Action: I checked logs to isolate the failing request, applied a targeted fix, and verified the full path end-to-end. Result: The demo ran smoothly without blocking the team."
    },
    {
      tag: "STAR • Ownership",
      q: "Describe a project where you had to learn an unfamiliar tool quickly.",
      a: "Situation/Task: A task required a framework I hadn't used in production. Action: I read the official docs, built a small isolated prototype first, and then integrated it cleanly. Result: I shipped the feature on schedule."
    }
  ]
};

const qaTabs = document.querySelectorAll(".tab-btn");
const qaBankGrid = document.getElementById("qa-bank-grid");

function renderQaBank(track = "frontend") {
  if (!qaBankGrid) return;
  const items = QA_BANK[track] || QA_BANK.frontend;
  qaBankGrid.innerHTML = items
    .map(
      (item) => `
      <div class="card qa-bank-card">
        <div class="q-tag">${item.tag}</div>
        <h4>${item.q}</h4>
        <div class="a-box"><strong>Strong Answer:</strong> ${item.a}</div>
      </div>
    `
    )
    .join("");
}

qaTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    qaTabs.forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    renderQaBank(tab.dataset.track);
  });
});

renderQaBank("frontend");
// --- LOGIN / SIGN-UP MODAL ---
const authModal = document.getElementById("auth-modal");
const authOpenBtn = document.getElementById("auth-open-btn");
const authCloseBtn = document.getElementById("auth-close-btn");
const guestContinueBtn = document.getElementById("guest-continue-btn");
const authSwitchBtn = document.getElementById("auth-switch-btn");
const authForm = document.getElementById("auth-form");
let isSignupMode = false;

function syncUserBadge() {
  const savedUser = JSON.parse(localStorage.getItem("ip_user") || "null");
  if (!authOpenBtn) return;
  authOpenBtn.textContent = savedUser
    ? `👤 ${savedUser.name} (Sign out)`
    : "Log in / Sign up";
}

authOpenBtn?.addEventListener("click", () => {
  const savedUser = JSON.parse(localStorage.getItem("ip_user") || "null");
  if (savedUser) {
    localStorage.removeItem("ip_user");
    syncUserBadge();
    return;
  }
  authModal?.classList.remove("hidden");
});

authCloseBtn?.addEventListener("click", () => authModal?.classList.add("hidden"));
guestContinueBtn?.addEventListener("click", () => authModal?.classList.add("hidden"));

authSwitchBtn?.addEventListener("click", () => {
  isSignupMode = !isSignupMode;
  document.getElementById("auth-eyebrow").textContent = isSignupMode ? "Create Account" : "Welcome Back";
  document.getElementById("auth-title").textContent = isSignupMode ? "Sign up for InterviewPulse" : "Log in to InterviewPulse";
  document.getElementById("auth-name-group").style.display = isSignupMode ? "block" : "none";
  document.getElementById("auth-submit-btn").textContent = isSignupMode ? "Create Free Account →" : "Log In →";
  document.getElementById("auth-switch-text").textContent = isSignupMode ? "Already have an account?" : "Don’t have an account?";
  authSwitchBtn.textContent = isSignupMode ? "Log in" : "Sign up";
});

authForm?.addEventListener("submit", (e) => {
  e.preventDefault();
  const email = document.getElementById("auth-email").value.trim();
  const rawName = document.getElementById("auth-name").value.trim();
  const name = rawName || email.split("@")[0] || "Candidate";
  localStorage.setItem("ip_user", JSON.stringify({ name, email }));
  syncUserBadge();
  authModal?.classList.add("hidden");
});

syncUserBadge();

// --- LIVE WEBCAM MIRROR ---
const toggleCamBtn = document.getElementById("toggle-cam-btn");
const userCamPreview = document.getElementById("user-cam-preview");
const camHint = document.getElementById("cam-hint");
let camStream = null;

function stopWebcam() {
  if (camStream) {
    camStream.getTracks().forEach((track) => track.stop());
    camStream = null;
  }
  if (userCamPreview) {
    userCamPreview.srcObject = null;
    userCamPreview.classList.add("hidden");
  }
  if (toggleCamBtn) toggleCamBtn.textContent = "Enable Camera";
  if (camHint) camHint.classList.remove("hidden");
}

toggleCamBtn?.addEventListener("click", async () => {
  if (camStream) {
    stopWebcam();
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    alert("Webcam is not supported in this browser.");
    return;
  }

  try {
    camStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user" },
      audio: false,
    });
    userCamPreview.srcObject = camStream;
    userCamPreview.classList.remove("hidden");
    camHint?.classList.add("hidden");
    toggleCamBtn.textContent = "Turn Off Camera";
  } catch (err) {
    alert("Camera access denied or no webcam found. Check browser permissions.");
  }
});