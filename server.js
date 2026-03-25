require("dotenv").config();
const express = require("express");
const multer  = require("multer");
const pdfParse = require("pdf-parse");
const fetch   = require("node-fetch");
const cors    = require("cors");
const helmet  = require("helmet");
const rateLimit = require("express-rate-limit");
const path    = require("path");
const fs      = require("fs");

const app  = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.ANTHROPIC_API_KEY || "";
const ACCESS_PW = process.env.ACCESS_PASSWORD || "";
const MAX_MB = parseInt(process.env.MAX_FILE_MB || "50");

// ── 보안 미들웨어 ──────────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "cdnjs.cloudflare.com"],
      styleSrc:  ["'self'", "'unsafe-inline'", "fonts.googleapis.com"],
      fontSrc:   ["'self'", "fonts.gstatic.com"],
      connectSrc:["'self'"],
      imgSrc:    ["'self'", "data:"],
    }
  }
}));
app.use(cors({ origin: false }));
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

// ── Rate Limiting ──────────────────────────────────────────────────
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: parseInt(process.env.RATE_LIMIT_PER_MIN || "30"),
  message: { error: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요." },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/", limiter);

// ── 비밀번호 검증 미들웨어 ────────────────────────────────────────
function authCheck(req, res, next) {
  if (!ACCESS_PW) return next();
  const pw = req.headers["x-access-password"] || "";
  if (pw !== ACCESS_PW) return res.status(401).json({ error: "비밀번호가 올바르지 않습니다." });
  next();
}

// ── Multer 설정 (메모리 저장) ─────────────────────────────────────
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === "application/pdf") cb(null, true);
    else cb(new Error("PDF 파일만 업로드 가능합니다."));
  }
});

// ── 텍스트 청킹 유틸 ──────────────────────────────────────────────
const CHUNK_SIZE  = 800;
const CHUNK_OVER  = 100;

function chunkText(text, source) {
  const sentences = text.split(/(?<=[.!?。\n])\s+/);
  const chunks = [];
  let current = "";
  let cIdx = 0;
  for (const s of sentences) {
    if ((current + s).length > CHUNK_SIZE && current.length > 0) {
      chunks.push({ id: cIdx++, source, text: current.trim() });
      current = current.slice(-CHUNK_OVER) + s + " ";
    } else {
      current += s + " ";
    }
  }
  if (current.trim()) chunks.push({ id: cIdx++, source, text: current.trim() });
  return chunks;
}

function retrieveChunks(chunks, query, topK = 12) {
  const qWords = query.toLowerCase().replace(/[^\wㄱ-ㅎ가-힣]/g, " ").split(/\s+/).filter(w => w.length > 1);
  const scored = chunks.map(c => {
    const t = c.text.toLowerCase();
    const score = qWords.reduce((acc, w) => acc + (t.split(w).length - 1), 0);
    return { ...c, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

// 서버 메모리에 PDF 청크 저장 (재시작 시 초기화 — 필요 시 Redis로 교체)
const pdfStore = new Map(); // sessionId → { name, chunks }[]

// ── API: 상태 확인 ─────────────────────────────────────────────────
app.get("/api/status", (req, res) => {
  res.json({
    ok: true,
    hasKey: !!API_KEY,
    requiresPassword: !!ACCESS_PW,
    maxFileMB: MAX_MB,
    version: "1.0.0"
  });
});

// ── API: 비밀번호 확인 ────────────────────────────────────────────
app.post("/api/auth", (req, res) => {
  if (!ACCESS_PW) return res.json({ ok: true });
  const { password } = req.body;
  if (password === ACCESS_PW) res.json({ ok: true });
  else res.status(401).json({ error: "비밀번호가 올바르지 않습니다." });
});

// ── API: PDF 업로드 & 파싱 ────────────────────────────────────────
app.post("/api/upload", authCheck, upload.array("files", 10), async (req, res) => {
  const sessionId = req.headers["x-session-id"] || "default";
  if (!pdfStore.has(sessionId)) pdfStore.set(sessionId, []);
  const docs = pdfStore.get(sessionId);

  const results = [];
  for (const file of (req.files || [])) {
    try {
      const parsed = await pdfParse(file.buffer);
      const chunks = chunkText(parsed.text, file.originalname);
      docs.push({ name: file.originalname, chunks, pages: parsed.numpages, chars: parsed.text.length });
      results.push({ name: file.originalname, pages: parsed.numpages, chunks: chunks.length, ok: true });
    } catch (e) {
      results.push({ name: file.originalname, ok: false, error: e.message });
    }
  }
  res.json({ results, totalDocs: docs.length });
});

// ── API: PDF URL 로드 ─────────────────────────────────────────────
app.post("/api/load-url", authCheck, async (req, res) => {
  const { url, sessionId = "default" } = req.body;
  if (!url || !url.startsWith("http")) return res.status(400).json({ error: "올바른 URL을 입력하세요." });

  try {
    const response = await fetch(url, { timeout: 30000 });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("pdf")) throw new Error("PDF 파일이 아닙니다.");
    const buffer = await response.buffer();
    const parsed = await pdfParse(buffer);
    const name = url.split("/").pop().split("?")[0] || "document.pdf";
    const chunks = chunkText(parsed.text, name);

    if (!pdfStore.has(sessionId)) pdfStore.set(sessionId, []);
    pdfStore.get(sessionId).push({ name, chunks, pages: parsed.numpages, chars: parsed.text.length });

    res.json({ name, pages: parsed.numpages, chunks: chunks.length, ok: true });
  } catch (e) {
    res.status(400).json({ error: "PDF 로드 실패: " + e.message });
  }
});

// ── API: 문서 목록 조회 ───────────────────────────────────────────
app.get("/api/docs", authCheck, (req, res) => {
  const sessionId = req.headers["x-session-id"] || "default";
  const docs = pdfStore.get(sessionId) || [];
  res.json({ docs: docs.map(d => ({ name: d.name, pages: d.pages, chunks: d.chunks.length })) });
});

// ── API: 문서 삭제 ────────────────────────────────────────────────
app.delete("/api/docs/:name", authCheck, (req, res) => {
  const sessionId = req.headers["x-session-id"] || "default";
  const docs = pdfStore.get(sessionId) || [];
  const filtered = docs.filter(d => d.name !== decodeURIComponent(req.params.name));
  pdfStore.set(sessionId, filtered);
  res.json({ ok: true, remaining: filtered.length });
});

// ── API: 채팅 ────────────────────────────────────────────────────
app.post("/api/chat", authCheck, async (req, res) => {
  if (!API_KEY) return res.status(500).json({ error: "서버에 API 키가 설정되지 않았습니다." });

  const { message, history = [], sessionId = "default" } = req.body;
  if (!message?.trim()) return res.status(400).json({ error: "메시지를 입력하세요." });

  const docs = pdfStore.get(sessionId) || [];
  if (docs.length === 0) return res.status(400).json({ error: "먼저 사고연감 PDF를 업로드하세요." });

  // 전체 청크에서 관련 청크 검색
  const allChunks = docs.flatMap(d => d.chunks);
  const relevant  = retrieveChunks(allChunks, message, 14);
  const context   = relevant.map(c => `[출처: ${c.source}]\n${c.text}`).join("\n\n---\n\n");

  const systemPrompt = `당신은 한국가스안전공사(KGS) 권역별 사고조사팀을 지원하는 전문 AI 어시스턴트입니다.
업로드된 가스사고연감 PDF를 기반으로 정확하고 실무적인 답변을 제공합니다.

【답변 원칙】
1. 연감 내용에 근거하여 답변하고 출처(파일명)를 명시합니다
2. 통계·수치는 연감 원문을 정확히 인용합니다
3. 연감에 없는 내용은 "업로드된 자료에서 확인되지 않습니다"라고 명시합니다
4. 현장 조사관이 즉시 활용할 수 있도록 핵심만 간결하게 정리합니다
5. 마크다운 형식(## 제목, - 항목, **강조**)을 활용하여 가독성을 높입니다

【지원 기능】
- 사고 유형별 통계 조회 (LPG·도시가스·고압가스)
- 유사 사고 사례 검색 및 비교
- 사고 원인 분석 및 재발방지 방안
- 연도별 사고 추이 분석

【검색된 연감 내용】
${context}`;

  const messages = [
    ...history.slice(-8).map(h => ({ role: h.role, content: h.content })),
    { role: "user", content: message }
  ];

  try {
    const apiRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": API_KEY,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1500,
        system: systemPrompt,
        messages
      })
    });

    const data = await apiRes.json();
    if (data.error) throw new Error(data.error.message);

    const answer = data.content[0].text;
    const usedSources = [...new Set(relevant.filter(c => answer.includes(c.source.split(".")[0])).map(c => c.source))];

    res.json({ answer, sources: usedSources, tokens: data.usage });
  } catch (e) {
    console.error("Chat error:", e.message);
    res.status(500).json({ error: "AI 응답 생성 중 오류가 발생했습니다: " + e.message });
  }
});

// ── 에러 핸들러 ──────────────────────────────────────────────────
app.use((err, req, res, next) => {
  if (err.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: `파일 크기는 ${MAX_MB}MB 이하여야 합니다.` });
  res.status(500).json({ error: err.message || "서버 오류가 발생했습니다." });
});

// ── SPA fallback ─────────────────────────────────────────────────
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`✅ KGS 사고연감 챗봇 서버 실행 중: http://localhost:${PORT}`);
  console.log(`   API 키: ${API_KEY ? "설정됨 ✓" : "❌ 미설정 (.env 확인)"}`);
  console.log(`   비밀번호: ${ACCESS_PW ? "설정됨 ✓" : "비활성화"}`);
});
