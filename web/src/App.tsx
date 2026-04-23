import { FormEvent, useEffect, useRef, useState } from "react";

type Asset = {
  id: string;
  title: string;
  type: string;
};

type QueryResponse = {
  answer: {
    answer: string;
    citations: string[];
    speech_file?: string | null;
  };
  trace: string[];
};

type IndexStatus = {
  status: "idle" | "uploading" | "indexing" | "ready" | "failed";
  message: string;
  ready: boolean;
  asset_count: number;
  chunk_count: number;
};

const API_BASE = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") ?? "http://127.0.0.1:8000";
const WS_BASE =
  import.meta.env.VITE_WS_BASE_URL?.replace(/\/$/, "") ?? "ws://127.0.0.1:8000";

async function parseJson(response: Response) {
  if (!response.ok) {
    throw new Error(await response.text());
  }
  return response.json();
}

export default function App() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [uploadStatus, setUploadStatus] = useState("");
  const [queryStatus, setQueryStatus] = useState("");
  const [question, setQuestion] = useState(
    "Compare the uploaded materials and prepare a master's-level lecture plan.",
  );
  const [role, setRole] = useState("faculty");
  const [goal, setGoal] = useState("teach");
  const [answer, setAnswer] = useState("No answer yet.");
  const [trace, setTrace] = useState("No run yet.");
  const [citations, setCitations] = useState<string[]>([]);
  const [replyAudioUrl, setReplyAudioUrl] = useState("");
  const [micState, setMicState] = useState("Mic idle");
  const [recording, setRecording] = useState(false);
  const [shouldAutoplayReply, setShouldAutoplayReply] = useState(false);
  const [detectedSpeechLanguage, setDetectedSpeechLanguage] = useState<string>("");
  const [indexStatus, setIndexStatus] = useState<IndexStatus>({
    status: "idle",
    message: "Upload files to start indexing.",
    ready: false,
    asset_count: 0,
    chunk_count: 0,
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const replyAudioRef = useRef<HTMLAudioElement | null>(null);
  const pollingRef = useRef(false);

  async function loadAssets() {
    const response = await fetch(`${API_BASE}/academic/assets`);
    const data = await parseJson(response);
    setAssets(data.assets ?? []);
  }

  async function loadIndexStatus() {
    const response = await fetch(`${API_BASE}/academic/index-status`);
    const data = (await parseJson(response)) as IndexStatus;
    setIndexStatus(data);
    return data;
  }

  async function pollUntilReady() {
    if (pollingRef.current) {
      return;
    }
    pollingRef.current = true;
    let attempts = 0;
    try {
      while (attempts < 120) {
        const status = await loadIndexStatus();
        if (status.ready || status.status === "failed") {
          if (status.ready) {
            setUploadStatus(
              `${status.message} Indexed ${status.asset_count} file(s) into ${status.chunk_count} chunk(s).`,
            );
            await loadAssets();
          } else {
            setUploadStatus(status.message);
          }
          return;
        } else {
          await new Promise((resolve) => window.setTimeout(resolve, 2000));
          attempts += 1;
        }
      }
      setUploadStatus("Indexing is still running. Refresh in a moment if this persists.");
    } finally {
      pollingRef.current = false;
    }
  }

  useEffect(() => {
    Promise.all([loadAssets(), loadIndexStatus()]).catch((error: unknown) => {
      setUploadStatus(error instanceof Error ? error.message : "Unable to load assets.");
    });
  }, []);

  useEffect(() => {
    if (indexStatus.status === "uploading" || indexStatus.status === "indexing") {
      void pollUntilReady();
    }
  }, [indexStatus.status]);

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("files") as HTMLInputElement | null;
    if (!input?.files?.length) {
      setUploadStatus("Choose one or more files first.");
      return;
    }

    const formData = new FormData();
    Array.from(input.files).forEach((file) => formData.append("files", file));
    setUploadStatus("Upload in progress. Your files are being saved now.");
    setIndexStatus((current) => ({
      ...current,
      status: "uploading",
      message: "Upload in progress. Your files are being saved now.",
      ready: false,
    }));

    try {
      const response = await fetch(`${API_BASE}/academic/upload`, {
        method: "POST",
        body: formData,
      });
      const data = await parseJson(response);
      setUploadStatus(data.message);
      setIndexStatus((current) => ({
        ...current,
        status: data.status,
        message: data.message,
        ready: false,
      }));
      input.value = "";
      void pollUntilReady();
    } catch (error: unknown) {
      setUploadStatus(error instanceof Error ? error.message : "Upload failed.");
    }
  }

  async function handleQuery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAcademicQuery("text", question);
  }

  async function runAcademicQuery(modality: "text" | "audio", textQuestion: string) {
    setQueryStatus(modality === "audio" ? "Running speech query..." : "Running academic query...");
    setTrace("Running...");
    setCitations([]);
    setReplyAudioUrl("");
    setShouldAutoplayReply(modality === "audio");

    try {
      const response = await fetch(`${API_BASE}/academic/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: {
            modality,
            text: textQuestion,
            audio_path: null,
            language: modality === "audio" ? detectedSpeechLanguage || null : null,
            user_role: role,
            goal,
          },
        }),
      });
      const data = (await parseJson(response)) as QueryResponse;
      setAnswer(data.answer.answer);
      setTrace(data.trace.join(" -> "));
      setCitations(data.answer.citations);

      const speechFile = data.answer.speech_file;
      if (speechFile) {
        const fileName = speechFile.split(/[\\/]/).pop();
        setReplyAudioUrl(fileName ? `${API_BASE}/outputs/${fileName}` : "");
      }

      setQueryStatus(
        speechFile
          ? "Answer ready with generated speech."
          : "Answer ready.",
      );
    } catch (error: unknown) {
      setQueryStatus(error instanceof Error ? error.message : "Query failed.");
      setAnswer("No answer yet.");
      setTrace("Run failed.");
      setReplyAudioUrl("");
      setShouldAutoplayReply(false);
    }
  }

  useEffect(() => {
    if (!replyAudioUrl || !shouldAutoplayReply || !replyAudioRef.current) {
      return;
    }

    void replyAudioRef.current.play().catch(() => {
      setQueryStatus("Answer ready. Tap play if your browser blocks autoplay.");
    });
  }, [replyAudioUrl, shouldAutoplayReply]);

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const socket = new WebSocket(`${WS_BASE}/ws/speech`);
      socket.binaryType = "arraybuffer";

      socket.onmessage = (event) => {
        const payload = JSON.parse(event.data);
        if (payload.type === "ready") {
          setMicState("Mic streaming");
        }
        if (payload.type === "progress") {
          setQueryStatus(`Streaming speech... ${payload.bytes_received} bytes sent`);
        }
        if (payload.type === "complete") {
          setQuestion(payload.transcript);
          setDetectedSpeechLanguage(payload.language || "");
          setMicState("Speech transcribed");
          setQueryStatus("Speech transcribed. Running academic query...");
          void runAcademicQuery("audio", payload.transcript);
        }
      };

      socket.onerror = () => setQueryStatus("Speech socket connection failed.");

      const recorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = async (evt) => {
        if (evt.data.size > 0 && socket.readyState === WebSocket.OPEN) {
          socket.send(await evt.data.arrayBuffer());
        }
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (socket.readyState === WebSocket.OPEN) {
          socket.send("stop");
        }
        setRecording(false);
      };

      recorder.start(500);
      setRecording(true);
      setMicState("Mic connecting");
      setQueryStatus("Microphone capture started.");
    } catch (error: unknown) {
      setQueryStatus(error instanceof Error ? error.message : "Unable to start microphone capture.");
    }
  }

  function stopRecording() {
    mediaRecorderRef.current?.stop();
  }

  const queryDisabled = !indexStatus.ready || recording;

  return (
    <main className="shell">
      <section className="hero">
        <div className="heroCopy">
          <p className="eyebrow">Academic Copilot Studio</p>
          <h1>Python backend, React frontend, multimodal academic workflows.</h1>
          <p className="lede">
            LangChain, LangGraph, LlamaIndex, LangSmith, and CrewAI are wired into the
            backend. React handles uploads, question flow, evidence inspection, and
            browser-based speech capture.
          </p>
        </div>
        <div className="heroCard">
          <div className="metric">
            <span>Backend</span>
            <strong>FastAPI + LangGraph + LangChain</strong>
          </div>
          <div className="metric">
            <span>Academic ingestion</span>
            <strong>LlamaIndex for papers, notes, slides, and audio</strong>
          </div>
          <div className="metric">
            <span>Speech path</span>
            <strong>WebSocket mic streaming for STT-ready audio capture</strong>
          </div>
        </div>
      </section>

      <section className="grid">
        <section className="panel">
          <div className="panelHead">
            <h2>Ingest materials</h2>
            <button
              className="ghost"
              onClick={() => {
                void Promise.all([loadAssets(), loadIndexStatus()]);
              }}
            >
              Refresh
            </button>
          </div>
          <form className="stack" onSubmit={handleUpload}>
            <input name="files" type="file" multiple />
            <button type="submit">Upload to corpus</button>
          </form>
          <p className="muted">{uploadStatus}</p>
          <p className="muted">
            Index status: {indexStatus.message}
            {indexStatus.ready
              ? ` Ready with ${indexStatus.asset_count} file(s) and ${indexStatus.chunk_count} chunk(s).`
              : ""}
          </p>
          <div className="assetList">
            {!assets.length ? (
              <p className="muted">No assets yet. Upload papers, notes, slides, or audio.</p>
            ) : (
              assets.map((asset) => (
                <article className="asset" key={asset.id}>
                  <strong>{asset.title}</strong>
                  <small>{asset.type}</small>
                </article>
              ))
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panelHead">
            <h2>Ask the copilot</h2>
            <span className="chip">{micState}</span>
          </div>
          <form className="stack" onSubmit={handleQuery}>
            <label>
              Role
              <select value={role} onChange={(event) => setRole(event.target.value)}>
                <option value="faculty">Faculty</option>
                <option value="researcher">Researcher</option>
                <option value="student">Student</option>
              </select>
            </label>
            <label>
              Goal
              <select value={goal} onChange={(event) => setGoal(event.target.value)}>
                <option value="teach">Teach</option>
                <option value="compare">Compare</option>
                <option value="critique">Critique</option>
                <option value="understand">Understand</option>
                <option value="revise">Revise</option>
                <option value="evaluate">Evaluate</option>
                <option value="draft">Draft</option>
              </select>
            </label>
            <label>
              Question
              <textarea
                rows={6}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
              />
            </label>
            <div className="actions">
              <button
                type="button"
                className="secondary"
                onClick={startRecording}
                disabled={queryDisabled}
              >
                Start speech
              </button>
              <button type="button" className="ghost" onClick={stopRecording} disabled={!recording}>
                Stop speech
              </button>
              <button type="submit" disabled={queryDisabled}>
                Run academic query
              </button>
            </div>
          </form>
          <p className="muted">
            {indexStatus.ready
              ? queryStatus
              : "Querying is locked until indexing finishes. You will be notified here when it is ready."}
          </p>
        </section>
      </section>

      <section className="grid">
        <section className="panel">
          <div className="panelHead">
            <h2>Answer</h2>
          </div>
          <article className={`prose ${answer === "No answer yet." ? "empty" : ""}`}>{answer}</article>
          {replyAudioUrl ? (
            <audio
              ref={replyAudioRef}
              controls
              autoPlay={shouldAutoplayReply}
              src={replyAudioUrl}
              style={{ marginTop: "16px", width: "100%" }}
            />
          ) : null}
        </section>

        <section className="panel">
          <div className="panelHead">
            <h2>Trace and citations</h2>
          </div>
          <div className="split">
            <div>
              <h3>Trace</h3>
              <pre className="code">{trace}</pre>
            </div>
            <div>
              <h3>Citations</h3>
              <ul className="citationList">
                {citations.map((citation) => (
                  <li key={citation}>{citation}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </section>
    </main>
  );
}
