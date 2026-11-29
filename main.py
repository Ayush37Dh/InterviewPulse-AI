import io
import os
from typing import List, Optional
from fastapi import FastAPI, File, HTTPException, UploadFile
from pydantic import BaseModel
from dotenv import load_dotenv
from pypdf import PdfReader
from google import genai
from google.genai import types
from pathlib import Path
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

load_dotenv()

app = FastAPI()
PUBLIC_DIR = Path(__file__).resolve().parent / "public"
app.mount("/static_public", StaticFiles(directory=PUBLIC_DIR), name="public")


@app.get("/")
def serve_home():
    return FileResponse(PUBLIC_DIR / "index.html")

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
client = genai.Client(api_key=GEMINI_API_KEY) if GEMINI_API_KEY else None

MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    "gemini-3.1-flash-lite",
]


class QAItem(BaseModel):
    question: str
    answer: str


class QuestionRequest(BaseModel):
    role: str
    difficulty: str
    question_number: int
    total_questions: int = 5
    resume_text: Optional[str] = ""
    job_description: Optional[str] = ""
    history: List[QAItem] = []


class EvaluateRequest(BaseModel):
    role: str
    difficulty: str
    total_fillers: int
    resume_text: Optional[str] = ""
    job_description: Optional[str] = ""
    transcript: List[QAItem]


class QuestionReview(BaseModel):
    question: str
    userAnswer: str
    feedback: str
    modelAnswer: str


class ScorecardReport(BaseModel):
    overallScore: int
    verdict: str
    technicalScore: int
    communicationScore: int
    structureScore: int
    improvements: List[str]
    reviews: List[QuestionReview]


@app.post("/api/parse-resume")
async def parse_resume(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Please upload a PDF file.")

    try:
        raw_bytes = await file.read()
        reader = PdfReader(io.BytesIO(raw_bytes))
        pages_text = [page.extract_text() or "" for page in reader.pages]
        full_text = "\n".join(pages_text).strip()

        if not full_text:
            raise HTTPException(
                status_code=400,
                detail="Could not extract text from this PDF. Try a text-based PDF.",
            )

        return {"resume_text": full_text[:12000], "filename": file.filename}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"PDF parsing failed: {str(e)}")


@app.post("/api/question")
def generate_question(req: QuestionRequest):
    if not client:
        raise HTTPException(status_code=500, detail="Server API key not configured.")

    history_text = "\n\n".join(
        f"Q{i+1}: {item.question}\nCandidate: {item.answer}"
        for i, item in enumerate(req.history)
    )

    resume_block = (
        f"Candidate Resume:\n{req.resume_text[:6000]}\n"
        if req.resume_text
        else "Candidate Resume: Not provided.\n"
    )
    jd_block = (
        f"Target Job Description:\n{req.job_description[:3000]}\n"
        if req.job_description
        else ""
    )

    prompt = f"""
You are a sharp technical & behavioral interviewer conducting a {req.total_questions}-question mock interview.
Target Role: {req.role}
Experience Level: {req.difficulty}
Current Question: {req.question_number} of {req.total_questions}

{resume_block}
{jd_block}

{f"Previous Q&A:{chr(10)}{history_text}{chr(10)}{chr(10)}Generate Question {req.question_number}. Build directly on the candidate's previous answer with a realistic follow-up, OR probe a specific project, skill, or gap from their resume/job description." if history_text else f"Generate Question 1: open by asking a targeted question grounded in a specific project, skill, or experience on the candidate's resume (or role fundamentals if no resume was uploaded)."}

Rules:
- Output ONLY the interview question (1 to 2 sentences max).
- Reference real details from the resume when available so the interview feels genuinely personalized.
- Do NOT include greetings, numbering, or commentary.
"""

    last_err = "All models are busy."
    for model in MODELS:
        try:
            response = client.models.generate_content(
                model=model,
                contents=prompt,
                config=types.GenerateContentConfig(temperature=0.7),
            )
            if response.text:
                return {"question": response.text.strip()}
        except Exception as e:
            last_err = str(e)

    raise HTTPException(status_code=502, detail=last_err)


@app.post("/api/evaluate")
def evaluate_interview(req: EvaluateRequest):
    if not client:
        raise HTTPException(status_code=500, detail="Server API key not configured.")

    transcript_text = "\n\n".join(
        f"Q{i+1}: {item.question}\nAnswer: {item.answer}"
        for i, item in enumerate(req.transcript)
    )

    context_note = ""
    if req.resume_text:
        context_note += f"\nCandidate Resume Context:\n{req.resume_text[:4000]}\n"
    if req.job_description:
        context_note += f"\nTarget Job Description:\n{req.job_description[:2000]}\n"

    prompt = f"""
You are an expert interview coach evaluating a mock interview for "{req.role}" ({req.difficulty}).
Total filler words spoken: {req.total_fillers}.
{context_note}

Interview Transcript:
{transcript_text}

Score the candidate from 0 to 100 across Technical/Evidence Accuracy, Communication & Delivery, and STAR Structure.
Provide a clear verdict, 3 actionable improvement steps, and for each question: concise feedback plus a polished rewrite ("modelAnswer") that improves the candidate's own experience into a strong recruiter-ready response.
"""

    last_err = "All models are busy."
    for model in MODELS:
        try:
            response = client.models.generate_content(
                model=model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=ScorecardReport,
                    temperature=0.4,
                ),
            )
            if response.text:
                return ScorecardReport.model_validate_json(response.text)
        except Exception as e:
            last_err = str(e)

    raise HTTPException(status_code=502, detail=last_err)
from pathlib import Path
from fastapi.staticfiles import StaticFiles
PUBLIC_DIR = Path(__file__).resolve().parent / "public"
if PUBLIC_DIR.is_dir():
    app.mount("/", StaticFiles(directory=PUBLIC_DIR, html=True), name="public")