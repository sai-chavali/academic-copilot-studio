import { ChangeEvent, FormEvent, SyntheticEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  AppBar,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  CssBaseline,
  Divider,
  FormControl,
  Grid,
  InputLabel,
  LinearProgress,
  List,
  ListItem,
  ListItemAvatar,
  ListItemText,
  MenuItem,
  Paper,
  Select,
  SelectChangeEvent,
  Stack,
  Tab,
  Tabs,
  TextField,
  ThemeProvider,
  Toolbar,
  Typography,
  createTheme,
} from "@mui/material";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import CloudUploadRoundedIcon from "@mui/icons-material/CloudUploadRounded";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import MicRoundedIcon from "@mui/icons-material/MicRounded";
import PauseCircleRoundedIcon from "@mui/icons-material/PauseCircleRounded";
import SchoolRoundedIcon from "@mui/icons-material/SchoolRounded";
import ScienceRoundedIcon from "@mui/icons-material/ScienceRounded";
import WorkspacePremiumRoundedIcon from "@mui/icons-material/WorkspacePremiumRounded";

type Role = "faculty" | "student" | "researcher";
type Goal = "understand" | "compare" | "critique" | "revise" | "teach" | "evaluate" | "draft";

type Asset = {
  id: string;
  title: string;
  type: string;
  path: string;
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
const WS_BASE = import.meta.env.VITE_WS_BASE_URL?.replace(/\/$/, "") ?? "ws://127.0.0.1:8000";

const roleConfig: Record<
  Role,
  {
    title: string;
    subtitle: string;
    hero: string;
    accent: string;
    canUpload: boolean;
    showDownloads: boolean;
    showCitations: boolean;
    showTrace: boolean;
    goals: { value: Goal; label: string }[];
    defaultGoal: Goal;
    defaultQuestion: string;
    answerHeading: string;
  }
> = {
  faculty: {
    title: "Faculty Workspace",
    subtitle: "Upload course materials, update the corpus, and shape teaching-ready answers.",
    hero: "A control room for lectures, class preparation, and curriculum support.",
    accent: "#7dd3fc",
    canUpload: true,
    showDownloads: true,
    showCitations: true,
    showTrace: true,
    goals: [
      { value: "teach", label: "Teach" },
      { value: "evaluate", label: "Evaluate" },
      { value: "revise", label: "Revise" },
      { value: "draft", label: "Draft" },
      { value: "understand", label: "Understand" },
    ],
    defaultGoal: "teach",
    defaultQuestion: "Build a lecture-ready teaching plan from the uploaded course material.",
    answerHeading: "Teaching Answer",
  },
  student: {
    title: "Student Workspace",
    subtitle: "Ask clean questions about faculty-uploaded material and download those files when needed.",
    hero: "Focused answers from the uploaded documents, without research clutter.",
    accent: "#a78bfa",
    canUpload: false,
    showDownloads: true,
    showCitations: false,
    showTrace: false,
    goals: [{ value: "understand", label: "Understand" }],
    defaultGoal: "understand",
    defaultQuestion: "Explain the main ideas from this document in simple language.",
    answerHeading: "Document Answer",
  },
  researcher: {
    title: "Researcher Workspace",
    subtitle: "Compare papers, inspect evidence, and work with citation-aware answers.",
    hero: "A darker, sharper surface for synthesis, critique, and paper comparison.",
    accent: "#34d399",
    canUpload: false,
    showDownloads: true,
    showCitations: true,
    showTrace: true,
    goals: [
      { value: "compare", label: "Compare" },
      { value: "critique", label: "Critique" },
      { value: "draft", label: "Draft" },
      { value: "understand", label: "Understand" },
    ],
    defaultGoal: "compare",
    defaultQuestion: "Compare the uploaded research papers and highlight the strongest differences.",
    answerHeading: "Research Answer",
  },
};

const theme = createTheme({
  palette: {
    mode: "dark",
    primary: { main: "#7dd3fc" },
    secondary: { main: "#a78bfa" },
    success: { main: "#34d399" },
    warning: { main: "#fbbf24" },
    background: {
      default: "#07111f",
      paper: "rgba(10, 18, 34, 0.84)",
    },
    text: {
      primary: "#edf4ff",
      secondary: "#9cb2d1",
    },
    divider: "rgba(140, 168, 204, 0.16)",
  },
  shape: {
    borderRadius: 22,
  },
  typography: {
    fontFamily: '"Aptos", "Segoe UI Variable", "Trebuchet MS", sans-serif',
    h1: {
      fontWeight: 700,
      letterSpacing: "-0.04em",
    },
    h2: {
      fontWeight: 700,
      letterSpacing: "-0.03em",
    },
    h3: {
      fontWeight: 700,
      letterSpacing: "-0.02em",
    },
    button: {
      textTransform: "none",
      fontWeight: 700,
    },
  },
  components: {
    MuiAppBar: {
      styleOverrides: {
        root: {
          background: "rgba(6, 12, 24, 0.78)",
          backdropFilter: "blur(18px)",
          borderBottom: "1px solid rgba(125, 211, 252, 0.12)",
          boxShadow: "none",
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          border: "1px solid rgba(125, 211, 252, 0.1)",
          background:
            "linear-gradient(180deg, rgba(13, 21, 39, 0.94), rgba(10, 18, 34, 0.88))",
          boxShadow: "0 28px 80px rgba(3, 8, 20, 0.44)",
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: "none",
        },
      },
    },
  },
});

async function parseJson(response: Response) {
  if (!response.ok) {
    throw new Error(await response.text());
  }
  return response.json();
}

function roleIcon(role: Role) {
  if (role === "faculty") return <WorkspacePremiumRoundedIcon />;
  if (role === "researcher") return <ScienceRoundedIcon />;
  return <SchoolRoundedIcon />;
}

function assetTone(type: string) {
  if (type.includes("paper")) return "#34d399";
  if (type.includes("slide")) return "#7dd3fc";
  if (type.includes("audio")) return "#fbbf24";
  return "#a78bfa";
}

export default function App() {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [uploadStatus, setUploadStatus] = useState("");
  const [queryStatus, setQueryStatus] = useState("");
  const [role, setRole] = useState<Role>("faculty");
  const [goal, setGoal] = useState<Goal>(roleConfig.faculty.defaultGoal);
  const [question, setQuestion] = useState(roleConfig.faculty.defaultQuestion);
  const [answer, setAnswer] = useState("No answer yet.");
  const [trace, setTrace] = useState("No run yet.");
  const [citations, setCitations] = useState<string[]>([]);
  const [replyAudioUrl, setReplyAudioUrl] = useState("");
  const [micState, setMicState] = useState("Mic idle");
  const [recording, setRecording] = useState(false);
  const [shouldAutoplayReply, setShouldAutoplayReply] = useState(false);
  const [detectedSpeechLanguage, setDetectedSpeechLanguage] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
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
  const activeRole = roleConfig[role];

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
    if (pollingRef.current) return;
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
        }
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        attempts += 1;
      }
      setUploadStatus("Indexing is still running. Refresh in a moment if this persists.");
    } finally {
      pollingRef.current = false;
    }
  }

  useEffect(() => {
    Promise.all([loadAssets(), loadIndexStatus()]).catch((error: unknown) => {
      setUploadStatus(error instanceof Error ? error.message : "Unable to load workspace.");
    });
  }, []);

  useEffect(() => {
    if (indexStatus.status === "uploading" || indexStatus.status === "indexing") {
      void pollUntilReady();
    }
  }, [indexStatus.status]);

  useEffect(() => {
    setGoal(roleConfig[role].defaultGoal);
    setQuestion(roleConfig[role].defaultQuestion);
    setQueryStatus("");
    setAnswer("No answer yet.");
    setCitations([]);
    setTrace("No run yet.");
    setReplyAudioUrl("");
  }, [role]);

  useEffect(() => {
    if (!replyAudioUrl || !shouldAutoplayReply || !replyAudioRef.current) return;
    void replyAudioRef.current.play().catch(() => {
      setQueryStatus("Answer ready. Tap play if autoplay is blocked.");
    });
  }, [replyAudioUrl, shouldAutoplayReply]);

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFiles.length) {
      setUploadStatus("Choose one or more files first.");
      return;
    }

    const formData = new FormData();
    selectedFiles.forEach((file) => formData.append("files", file));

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
      setSelectedFiles([]);
      setIndexStatus((current) => ({
        ...current,
        status: data.status,
        message: data.message,
        ready: false,
      }));
      void pollUntilReady();
    } catch (error: unknown) {
      setUploadStatus(error instanceof Error ? error.message : "Upload failed.");
    }
  }

  async function runAcademicQuery(modality: "text" | "audio", textQuestion: string) {
    setQueryStatus(modality === "audio" ? "Running speech query..." : "Running document query...");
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

      setQueryStatus(speechFile ? "Answer ready with audio." : "Answer ready.");
    } catch (error: unknown) {
      setQueryStatus(error instanceof Error ? error.message : "Query failed.");
      setAnswer("No answer yet.");
      setTrace("Run failed.");
      setReplyAudioUrl("");
    }
  }

  async function handleQuery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAcademicQuery("text", question);
  }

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
          setQueryStatus("Speech transcribed. Running the document query...");
          void runAcademicQuery("audio", payload.transcript);
        }
      };

      socket.onerror = () => setQueryStatus("Speech connection failed.");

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
    setMicState("Processing speech");
  }

  function handleRoleChange(_: SyntheticEvent, nextRole: Role) {
    if (nextRole) {
      setRole(nextRole);
    }
  }

  function handleGoalChange(event: SelectChangeEvent<Goal>) {
    setGoal(event.target.value as Goal);
  }

  function handleFileSelection(event: ChangeEvent<HTMLInputElement>) {
    setSelectedFiles(Array.from(event.target.files ?? []));
  }

  const queryDisabled = !indexStatus.ready || recording;
  const headerStats = useMemo(
    () => [
      { label: "Corpus files", value: `${indexStatus.asset_count}` },
      { label: "Indexed chunks", value: `${indexStatus.chunk_count}` },
      { label: "Mode", value: activeRole.title.replace(" Workspace", "") },
    ],
    [activeRole.title, indexStatus.asset_count, indexStatus.chunk_count],
  );

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box
        sx={{
          minHeight: "100vh",
          background:
            "radial-gradient(circle at top left, rgba(125, 211, 252, 0.14), transparent 28%), radial-gradient(circle at top right, rgba(167, 139, 250, 0.12), transparent 30%), linear-gradient(180deg, #07111f 0%, #091425 48%, #050b16 100%)",
        }}
      >
        <AppBar position="sticky">
          <Toolbar sx={{ minHeight: 78 }}>
            <Stack direction="row" spacing={2} alignItems="center" sx={{ flexGrow: 1 }}>
              <Avatar
                variant="rounded"
                sx={{
                  bgcolor: "rgba(125, 211, 252, 0.08)",
                  width: 48,
                  height: 48,
                  p: 0.5,
                }}
              >
                <Box
                  component="img"
                  src="/book-logo.svg"
                  alt="Book logo"
                  sx={{ width: 34, height: 34, display: "block" }}
                />
              </Avatar>
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 800 }}>
                  Academic Copilot Studio
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Workspace for faculty, student and researchers
                </Typography>
              </Box>
            </Stack>
            <Chip
              color={indexStatus.ready ? "success" : indexStatus.status === "failed" ? "warning" : "primary"}
              label={indexStatus.ready ? "Ready" : indexStatus.status}
              sx={{ fontWeight: 700 }}
            />
          </Toolbar>
        </AppBar>

        <Container maxWidth="xl" sx={{ py: { xs: 3, md: 5 } }}>
          <Card sx={{ overflow: "hidden", mb: 3 }}>
            <CardContent sx={{ p: { xs: 3, md: 4 } }}>
              <Grid container spacing={3} alignItems="center">
                <Grid size={{ xs: 12, md: 8 }}>
                  <Stack spacing={2.5}>
                    <Chip
                      label={activeRole.title}
                      icon={roleIcon(role)}
                      sx={{
                        alignSelf: "flex-start",
                        bgcolor: "rgba(255,255,255,0.04)",
                        color: activeRole.accent,
                        border: `1px solid ${activeRole.accent}33`,
                      }}
                    />
                    <Typography variant="h1" sx={{ fontSize: { xs: "2.5rem", md: "4.5rem" } }}>
                      Built for real academic work.
                    </Typography>
                    <Typography variant="h5" color="text.secondary" sx={{ maxWidth: 820, lineHeight: 1.5 }}>
                      {activeRole.hero}
                    </Typography>
                    <Tabs
                      value={role}
                      onChange={handleRoleChange}
                      textColor="inherit"
                      indicatorColor="primary"
                      variant="scrollable"
                      allowScrollButtonsMobile
                      sx={{
                        "& .MuiTab-root": {
                          minHeight: 54,
                          borderRadius: 999,
                          mr: 1,
                          px: 2,
                          color: "text.secondary",
                        },
                      }}
                    >
                      <Tab value="faculty" label="Faculty" icon={<WorkspacePremiumRoundedIcon />} iconPosition="start" />
                      <Tab value="student" label="Student" icon={<SchoolRoundedIcon />} iconPosition="start" />
                      <Tab value="researcher" label="Researcher" icon={<ScienceRoundedIcon />} iconPosition="start" />
                    </Tabs>
                  </Stack>
                </Grid>
                <Grid size={{ xs: 12, md: 4 }}>
                  <Stack spacing={2}>
                    {headerStats.map((item) => (
                      <Paper
                        key={item.label}
                        sx={{
                          p: 2.25,
                          borderRadius: 4,
                          border: "1px solid rgba(255,255,255,0.06)",
                          background:
                            "linear-gradient(180deg, rgba(255,255,255,0.05), rgba(255,255,255,0.02))",
                        }}
                      >
                        <Typography variant="body2" color="text.secondary">
                          {item.label}
                        </Typography>
                        <Typography variant="h4" sx={{ mt: 0.5 }}>
                          {item.value}
                        </Typography>
                      </Paper>
                    ))}
                  </Stack>
                </Grid>
              </Grid>
            </CardContent>
          </Card>

          <Grid container spacing={3}>
            <Grid size={{ xs: 12, lg: 4 }}>
              <Stack spacing={3}>
                <Card>
                  <CardContent sx={{ p: 3 }}>
                    <Stack spacing={2.5}>
                      <Box>
                        <Typography variant="h5">Workspace Header</Typography>
                        <Typography variant="body1" color="text.secondary" sx={{ mt: 1 }}>
                          {activeRole.subtitle}
                        </Typography>
                      </Box>
                      <Divider />
                      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                        <Chip label={`Role: ${activeRole.title.replace(" Workspace", "")}`} />
                        <Chip label={`Mic: ${micState}`} variant="outlined" />
                      </Stack>
                      {indexStatus.status === "uploading" || indexStatus.status === "indexing" ? (
                        <LinearProgress sx={{ borderRadius: 999, height: 8 }} />
                      ) : null}
                      <Alert
                        severity={indexStatus.status === "failed" ? "warning" : "info"}
                        sx={{ borderRadius: 3 }}
                      >
                        {indexStatus.message}
                      </Alert>
                      {uploadStatus ? (
                        <Typography variant="body2" color="text.secondary">
                          {uploadStatus}
                        </Typography>
                      ) : null}
                      <Button variant="outlined" onClick={() => void Promise.all([loadAssets(), loadIndexStatus()])}>
                        Refresh workspace
                      </Button>
                    </Stack>
                  </CardContent>
                </Card>

                {activeRole.canUpload ? (
                  <Card>
                    <CardContent sx={{ p: 3 }}>
                      <Stack spacing={2.5} component="form" onSubmit={handleUpload}>
                        <Box>
                          <Typography variant="h5">Faculty Upload</Typography>
                          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                            Upload notes, slides, papers, and source material for the class corpus.
                          </Typography>
                        </Box>
                        <Button
                          component="label"
                          variant="contained"
                          startIcon={<CloudUploadRoundedIcon />}
                          sx={{ alignSelf: "flex-start" }}
                        >
                          Choose files
                          <input hidden multiple type="file" onChange={handleFileSelection} />
                        </Button>
                        <Typography variant="body2" color="text.secondary">
                          {selectedFiles.length
                            ? `${selectedFiles.length} file(s) selected: ${selectedFiles.map((file) => file.name).join(", ")}`
                            : "No files selected yet."}
                        </Typography>
                        <Button
                          type="submit"
                          variant="contained"
                          disabled={!selectedFiles.length}
                          startIcon={<CloudUploadRoundedIcon />}
                        >
                          Upload to corpus
                        </Button>
                      </Stack>
                    </CardContent>
                  </Card>
                ) : null}

                <Card>
                  <CardContent sx={{ p: 3 }}>
                    <Stack spacing={2.5}>
                      <Box>
                        <Typography variant="h5">Materials</Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                          {role === "student"
                            ? "Students can download faculty-uploaded materials directly from here."
                            : "Browse the current corpus and download files when needed."}
                        </Typography>
                      </Box>
                      <List sx={{ p: 0 }}>
                        {!assets.length ? (
                          <Typography variant="body2" color="text.secondary">
                            No materials are available yet.
                          </Typography>
                        ) : (
                          assets.map((asset) => (
                            <ListItem
                              key={asset.id}
                              disableGutters
                              secondaryAction={
                                activeRole.showDownloads ? (
                                  <Button
                                    href={`${API_BASE}/academic/assets/${encodeURIComponent(asset.id)}/download`}
                                    target="_blank"
                                    rel="noreferrer"
                                    startIcon={<DownloadRoundedIcon />}
                                  >
                                    Download
                                  </Button>
                                ) : null
                              }
                              sx={{
                                py: 1.25,
                                px: 0,
                                borderBottom: "1px solid rgba(255,255,255,0.05)",
                              }}
                            >
                              <ListItemAvatar>
                                <Avatar sx={{ bgcolor: `${assetTone(asset.type)}20`, color: assetTone(asset.type) }}>
                                  {roleIcon(role)}
                                </Avatar>
                              </ListItemAvatar>
                              <ListItemText
                                primary={asset.title}
                                secondary={`${asset.type} material`}
                                primaryTypographyProps={{ fontWeight: 700 }}
                              />
                            </ListItem>
                          ))
                        )}
                      </List>
                    </Stack>
                  </CardContent>
                </Card>
              </Stack>
            </Grid>

            <Grid size={{ xs: 12, lg: 8 }}>
              <Stack spacing={3}>
                <Card>
                  <CardContent sx={{ p: { xs: 3, md: 4 } }}>
                    <Stack spacing={3} component="form" onSubmit={handleQuery}>
                      <Box>
                        <Typography variant="h4">Ask the Workspace</Typography>
                        <Typography variant="body1" color="text.secondary" sx={{ mt: 1 }}>
                          {role === "student"
                            ? "Students get direct answers based on the uploaded documents."
                            : role === "researcher"
                            ? "Researchers can compare, critique, and inspect document-grounded responses."
                            : "Faculty can ask for teaching plans, revisions, and evaluation support."}
                        </Typography>
                      </Box>

                      <Grid container spacing={2}>
                        <Grid size={{ xs: 12, md: 6 }}>
                          <FormControl fullWidth>
                            <InputLabel id="role-label">Role</InputLabel>
                            <Select labelId="role-label" label="Role" value={role} onChange={(event) => setRole(event.target.value as Role)}>
                              <MenuItem value="faculty">Faculty</MenuItem>
                              <MenuItem value="student">Student</MenuItem>
                              <MenuItem value="researcher">Researcher</MenuItem>
                            </Select>
                          </FormControl>
                        </Grid>
                        <Grid size={{ xs: 12, md: 6 }}>
                          <FormControl fullWidth>
                            <InputLabel id="goal-label">Goal</InputLabel>
                            <Select labelId="goal-label" label="Goal" value={goal} onChange={handleGoalChange}>
                              {activeRole.goals.map((item) => (
                                <MenuItem key={item.value} value={item.value}>
                                  {item.label}
                                </MenuItem>
                              ))}
                            </Select>
                          </FormControl>
                        </Grid>
                      </Grid>

                      <TextField
                        label="Question"
                        multiline
                        minRows={6}
                        value={question}
                        onChange={(event) => setQuestion(event.target.value)}
                        helperText={
                          role === "student"
                            ? "Student answers stay simple and grounded in the uploaded material."
                            : "Ask about the currently indexed documents."
                        }
                      />

                      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
                        <Button
                          variant="outlined"
                          startIcon={<MicRoundedIcon />}
                          onClick={startRecording}
                          disabled={queryDisabled}
                        >
                          Start speech
                        </Button>
                        <Button
                          variant="outlined"
                          color="secondary"
                          startIcon={<PauseCircleRoundedIcon />}
                          onClick={stopRecording}
                          disabled={!recording}
                        >
                          Stop speech
                        </Button>
                        <Button type="submit" variant="contained" disabled={queryDisabled} startIcon={<AutoAwesomeRoundedIcon />}>
                          Ask now
                        </Button>
                      </Stack>

                      <Alert severity={indexStatus.ready ? "success" : "info"} sx={{ borderRadius: 3 }}>
                        {indexStatus.ready
                          ? queryStatus || "The corpus is ready for questions."
                          : "Querying stays locked until indexing finishes."}
                      </Alert>
                    </Stack>
                  </CardContent>
                </Card>

                <Grid container spacing={3}>
                  <Grid size={{ xs: 12, md: activeRole.showCitations || activeRole.showTrace ? 7 : 12 }}>
                    <Card sx={{ height: "100%" }}>
                      <CardContent sx={{ p: { xs: 3, md: 4 } }}>
                        <Stack spacing={2.5}>
                          <Box>
                            <Typography variant="h4">{activeRole.answerHeading}</Typography>
                            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                              {role === "student"
                                ? "According to the uploaded document, this area gives the cleanest answer without citation noise."
                                : "Answer output from the current indexed corpus."}
                            </Typography>
                          </Box>
                          <Paper
                            sx={{
                              p: 3,
                              borderRadius: 4,
                              border: "1px solid rgba(255,255,255,0.06)",
                              background:
                                "linear-gradient(180deg, rgba(255,255,255,0.04), rgba(255,255,255,0.02))",
                            }}
                          >
                            <Typography sx={{ whiteSpace: "pre-wrap", lineHeight: 1.85, color: "text.primary" }}>
                              {answer}
                            </Typography>
                          </Paper>
                          {replyAudioUrl ? (
                            <audio
                              ref={replyAudioRef}
                              controls
                              autoPlay={shouldAutoplayReply}
                              src={replyAudioUrl}
                              style={{ width: "100%" }}
                            />
                          ) : null}
                        </Stack>
                      </CardContent>
                    </Card>
                  </Grid>

                  {activeRole.showCitations || activeRole.showTrace ? (
                    <Grid size={{ xs: 12, md: 5 }}>
                      <Stack spacing={3} sx={{ height: "100%" }}>
                        {activeRole.showCitations ? (
                          <Card>
                            <CardContent sx={{ p: 3 }}>
                              <Stack spacing={2}>
                                <Typography variant="h5">Research Signals</Typography>
                                {!citations.length ? (
                                  <Typography variant="body2" color="text.secondary">
                                    No citations returned for this answer.
                                  </Typography>
                                ) : (
                                  citations.map((citation) => (
                                    <Paper
                                      key={citation}
                                      sx={{
                                        p: 2,
                                        borderRadius: 3,
                                        border: "1px solid rgba(52, 211, 153, 0.14)",
                                        bgcolor: "rgba(52, 211, 153, 0.06)",
                                      }}
                                    >
                                      <Typography variant="body2">{citation}</Typography>
                                    </Paper>
                                  ))
                                )}
                              </Stack>
                            </CardContent>
                          </Card>
                        ) : null}

                        {activeRole.showTrace ? (
                          <Card sx={{ flexGrow: 1 }}>
                            <CardContent sx={{ p: 3 }}>
                              <Stack spacing={2}>
                                <Typography variant="h5">Run Trace</Typography>
                                <Paper
                                  sx={{
                                    p: 2.5,
                                    borderRadius: 3,
                                    bgcolor: "rgba(8, 13, 28, 0.96)",
                                    border: "1px solid rgba(125, 211, 252, 0.12)",
                                  }}
                                >
                                  <Typography
                                    component="pre"
                                    sx={{
                                      m: 0,
                                      whiteSpace: "pre-wrap",
                                      wordBreak: "break-word",
                                      fontFamily: '"Consolas", "Cascadia Code", monospace',
                                      fontSize: 13,
                                      color: "#c5e4ff",
                                    }}
                                  >
                                    {trace}
                                  </Typography>
                                </Paper>
                              </Stack>
                            </CardContent>
                          </Card>
                        ) : null}
                      </Stack>
                    </Grid>
                  ) : null}
                </Grid>
              </Stack>
            </Grid>
          </Grid>
        </Container>

        <Box
          component="footer"
          sx={{
            borderTop: "1px solid rgba(125, 211, 252, 0.08)",
            background: "rgba(4, 9, 19, 0.88)",
          }}
        >
          <Container maxWidth="xl" sx={{ py: 3 }}>
            <Stack
              direction={{ xs: "column", md: "row" }}
              spacing={1.5}
              justifyContent="space-between"
              style={{padding: "0 14rem"}}
              alignItems={{ xs: "flex", md: "center" }}
            >
              <Typography variant="body2" color="text.secondary">
                Academic Copilot Studio
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Faculty upload and teach. Students download and ask. Researchers compare and inspect.
                <p style={{padding:"0 4rem"}}>Made with <span>❤️</span> by Sai Chavali to Vishnu College</p>
              </Typography>
            </Stack>
          </Container>
        </Box>
      </Box>
    </ThemeProvider>
  );
}
