# Academic Copilot Studio

Academic Copilot Studio is a fresh restart of the project as a **Python backend plus React frontend** for academic multimodal workflows.

## What it is

This is not a generic RAG chatbot. It is structured for faculty, researchers, and students who need:

- paper comparison
- lecture preparation
- spoken question intake
- critique and methodology review
- multimodal ingestion for notes, slides, text data, and audio

## Framework split

The backend is where the LLM stack lives:

- `LangChain` for model orchestration
- `LangGraph` for the workflow state machine
- `LlamaIndex` for academic artifact ingestion
- `LangSmith` for tracing and evaluation hooks
- `CrewAI` as a multi-agent review boundary

The frontend is React and handles:

- uploads
- question composition
- asset browsing
- microphone capture
- WebSocket speech transmission

## Project structure

- `backend/` Python FastAPI application
- `web/` React + Vite frontend
- `data/` uploaded and ingested academic materials
- `outputs/` generated output files

Two old locked directories may still exist from the previous broken attempt:

- `frontend/`
- `learning/`

They are intentionally ignored and not used by this fresh rebuild.

## Backend setup

1. Create or activate your Python environment.
2. Install dependencies:

```bash
pip install -r requirements.txt
```

3. Copy environment variables:

```bash
copy .env.example .env
```

4. Run the API:

```bash
uvicorn backend.main:app --reload
```

Backend endpoints:

- `GET /`
- `GET /health`
- `GET /academic/assets`
- `POST /academic/upload`
- `POST /academic/sync`
- `POST /academic/query`
- `WS /ws/speech`

## Frontend setup

1. Go into the web app:

```bash
cd web
```

2. Install dependencies:

```bash
npm install
```

3. Copy the frontend env file:

```bash
copy .env.example .env
```

4. Run the app:

```bash
npm run dev
```

5. Open:

```text
http://127.0.0.1:5173/
```

## Current capabilities

- upload files into `data/`
- ingest and parse local materials once into a persisted local corpus store
- retrieve relevant local chunks for each question
- ask academic questions
- stream microphone audio over WebSocket
- transcribe speech without permanently storing raw audio
- run a LangGraph academic workflow
- generate text output plus Azure TTS audio output

The question-answering path is now designed to be document-grounded:

- it retrieves from your uploaded local files
- it instructs the model to use only supplied evidence
- it tells the model to say when the uploaded material is insufficient

The RAG flow is now:

1. Upload or sync files into the local corpus store
2. Persist parsed text and chunks once
3. Run repeated queries against the stored corpus
4. Retrieve only relevant chunks per question

This app does not use a web-browsing tool in its answer path.

## Next production upgrades

- real PDF parsing
- real STT and TTS calls
- image OCR and chart understanding
- citation-grounded answers
- CrewAI specialist review service
- LangSmith evaluation datasets
