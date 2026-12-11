import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import express from 'express';
import type { Division } from './src/shared/studio.ts';
import {
  getAiBudgetStatusSnapshot,
  setBudgetConfig,
} from './server/budget.ts';
import {
  db,
  FB_CREATORS_DIR,
  getFbCreatorPostsForBatch,
  getRecentAiUsageEntries,
  getStudioStateSnapshot,
  nowIso,
  PROJECTS_DIR,
  pushMessageBus,
  STORAGE_ROOT,
} from './server/db.ts';
import { broadcastSse, getActiveSseClientCount, registerSseClient } from './server/events.ts';
import {
  approveCreatorPost,
  editCreatorPost,
  isFbCreatorsRunning,
  regenerateCreatorPost,
  startGenerateAllFacebookContent,
} from './server/fbCreators.ts';
import {
  discoverFreeGeminiModels,
  getModelHealthReport,
  resetGeminiQuotaFlagsForManualRecheck,
  verifyGeminiHealth,
} from './server/gemini.ts';
import { getFreeImageProviderDiagnostics, testImageGeneratorHealth } from './server/media.ts';
import {
  configureScheduler,
  handleQcRecovery,
  isStudioBusy,
  schedulerState,
  startDualProduction,
} from './server/pipeline.ts';
import { generateFreshTopicSuggestions, getOrGenerateTopicSuggestions } from './server/topics.ts';
import { verifyFfmpegAndFfprobe } from './server/video.ts';

const PORT = Number(process.env.PORT) || 3000;

function isPathInsideBase(targetPath: string, baseDir: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // 1. Server-Sent Events stream
  app.get('/api/events', (_req, res) => {
    registerSseClient(res);
  });

  // 2. Full studio state
  app.get('/api/studio/state', (req, res) => {
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
    const fbBatchId = typeof req.query.fbBatchId === 'string' ? req.query.fbBatchId : undefined;
    const state = getStudioStateSnapshot(schedulerState, projectId, fbBatchId);
    res.json(state);
  });

  // 3. Topic suggestions & refresh
  app.get('/api/topics/suggestions', async (_req, res) => {
    try {
      const topics = await getOrGenerateTopicSuggestions();
      res.json({ topics });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/topics/refresh', async (_req, res) => {
    try {
      const topics = await generateFreshTopicSuggestions();
      broadcastSse('studio:state', getStudioStateSnapshot(schedulerState));
      res.json({ topics });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // 4. One-Click Dual Video Production
  app.post('/api/studio/generate-pair', async (req, res) => {
    try {
      if (isStudioBusy()) {
        res.status(409).json({ error: 'Produksi ganda sedang berjalan. Mohon tunggu hingga selesai.' });
        return;
      }
      const topicId = typeof req.body?.topicId === 'string' ? req.body.topicId : undefined;
      const result = await startDualProduction(topicId);
      res.status(202).json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // 5. Manual QC Recovery
  app.post('/api/qc/recover', async (req, res) => {
    try {
      const { projectId, division, action, sceneIndex } = req.body ?? {};
      if (
        typeof projectId !== 'string' ||
        (division !== 'youtube' && division !== 'facebook') ||
        !['USE_BEST_FRAME', 'RETRY_SCENE', 'RETRY_HEAL', 'CONTINUE_PRODUCTION'].includes(action)
      ) {
        res.status(400).json({ error: 'Parameter pemulihan QC tidak valid.' });
        return;
      }
      const result = await handleQcRecovery({
        projectId,
        division: division as Division,
        action,
        sceneIndex: typeof sceneIndex === 'number' ? sceneIndex : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // 6. Serve verified scene asset image safely
  app.get('/api/assets/:assetId/image', (req, res) => {
    const asset = db.prepare(`SELECT file_path FROM assets WHERE id = ?`).get(req.params.assetId) as
      | { file_path: string }
      | undefined;
    if (!asset || !isPathInsideBase(asset.file_path, STORAGE_ROOT) || !fs.existsSync(asset.file_path)) {
      res.status(404).json({ error: 'Aset gambar tidak ditemukan.' });
      return;
    }
    res.sendFile(path.resolve(asset.file_path));
  });

  // 7. Serve rendered video thumbnail safely
  app.get('/api/videos/:division/:projectId/thumbnail', (req, res) => {
    const division = req.params.division;
    const projectId = req.params.projectId;
    if (division !== 'youtube' && division !== 'facebook') {
      res.status(400).json({ error: 'Divisi tidak valid.' });
      return;
    }
    const job = db
      .prepare(`SELECT thumbnail_path FROM render_jobs WHERE project_id = ? AND division = ?`)
      .get(projectId, division) as { thumbnail_path: string | null } | undefined;
    if (!job?.thumbnail_path || !isPathInsideBase(job.thumbnail_path, PROJECTS_DIR) || !fs.existsSync(job.thumbnail_path)) {
      res.status(404).json({ error: 'Thumbnail belum tersedia.' });
      return;
    }
    res.sendFile(path.resolve(job.thumbnail_path));
  });

  // 8. Video Streaming with HTTP 206 Range Support
  app.get('/api/videos/:division/:projectId/stream', (req, res) => {
    const division = req.params.division;
    const projectId = req.params.projectId;
    if (division !== 'youtube' && division !== 'facebook') {
      res.status(400).json({ error: 'Divisi tidak valid.' });
      return;
    }

    const job = db
      .prepare(`SELECT output_path FROM render_jobs WHERE project_id = ? AND division = ?`)
      .get(projectId, division) as { output_path: string | null } | undefined;

    if (!job?.output_path || !isPathInsideBase(job.output_path, PROJECTS_DIR) || !fs.existsSync(job.output_path)) {
      res.status(404).json({ error: 'File video MP4 belum tersedia.' });
      return;
    }

    const videoPath = path.resolve(job.output_path);
    const stat = fs.statSync(videoPath);
    const fileSize = stat.size;
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      if (isNaN(start) || isNaN(end) || start >= fileSize || end >= fileSize || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const chunksize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': 'video/mp4',
      });
      fs.createReadStream(videoPath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Accept-Ranges': 'bytes',
        'Content-Type': 'video/mp4',
      });
      fs.createReadStream(videoPath).pipe(res);
    }
  });

  // 9. Video Download (Android & PC friendly attachment header)
  app.get('/api/videos/:division/:projectId/download', (req, res) => {
    const division = req.params.division;
    const projectId = req.params.projectId;
    if (division !== 'youtube' && division !== 'facebook') {
      res.status(400).json({ error: 'Divisi tidak valid.' });
      return;
    }

    const job = db
      .prepare(`SELECT output_path FROM render_jobs WHERE project_id = ? AND division = ?`)
      .get(projectId, division) as { output_path: string | null } | undefined;

    if (!job?.output_path || !isPathInsideBase(job.output_path, PROJECTS_DIR) || !fs.existsSync(job.output_path)) {
      res.status(404).json({ error: 'File video MP4 belum tersedia untuk diunduh.' });
      return;
    }

    const filename =
      division === 'youtube' ? `kenzie_youtube_shorts_${projectId}.mp4` : `kenzie_facebook_reels_${projectId}.mp4`;
    res.download(path.resolve(job.output_path), filename);
  });

  // 10. YouTube Manual Preview Played & Manual Approval Gate (NEVER auto-uploads)
  app.post('/api/youtube/preview-played', (req, res) => {
    const projectId = req.body?.projectId;
    if (typeof projectId !== 'string') {
      res.status(400).json({ error: 'projectId wajib diisi.' });
      return;
    }
    db.prepare(`UPDATE projects SET youtube_preview_played = 1, updated_at = ? WHERE id = ?`).run(nowIso(), projectId);
    const snap = getStudioStateSnapshot(schedulerState, projectId);
    broadcastSse('studio:state', snap);
    res.json({ ok: true, youtubePreviewPlayed: true });
  });

  app.post('/api/youtube/approve-upload', (req, res) => {
    const projectId = req.body?.projectId;
    if (typeof projectId !== 'string') {
      res.status(400).json({ error: 'projectId wajib diisi.' });
      return;
    }
    const project = db.prepare(`SELECT * FROM projects WHERE id = ?`).get(projectId) as Record<string, unknown> | undefined;
    if (!project) {
      res.status(404).json({ error: 'Proyek tidak ditemukan.' });
      return;
    }

    const ytChecks = db
      .prepare(`SELECT passed FROM quality_checks WHERE project_id = ? AND division = 'youtube'`)
      .all(projectId) as { passed: number }[];
    const qc6Passed = ytChecks.length === 6 && ytChecks.every((c) => c.passed === 1);
    const previewPlayed = Number(project.youtube_preview_played) === 1;

    if (!qc6Passed) {
      res.status(403).json({ error: 'Persetujuan ditolak: QC YouTube harus lulus 6/6 terlebih dahulu.' });
      return;
    }
    if (!previewPlayed) {
      res.status(403).json({ error: 'Persetujuan ditolak: Putar preview video YouTube terlebih dahulu sebelum menyetujui.' });
      return;
    }

    const approvedAt = nowIso();
    db.prepare(`UPDATE projects SET youtube_status = 'APPROVED', youtube_approved_for_upload = 1, youtube_approved_at = ?, updated_at = ? WHERE id = ?`).run(
      approvedAt,
      approvedAt,
      projectId
    );
    const msg = pushMessageBus(
      projectId,
      'USER',
      'YUKI & AYANE',
      'youtube',
      'approval',
      'SETUJUI UPLOAD dikonfirmasi secara manual (non-otomatis). File YouTube Shorts siap diunggah oleh operator.'
    );
    broadcastSse('message:bus', msg);
    broadcastSse('studio:state', getStudioStateSnapshot(schedulerState, projectId));
    res.json({ ok: true, approvedAt });
  });

  // 10b. Facebook Content Creator (4-Agent Collaborative Pipeline: YUZUKI -> MIZUKI -> HINATA -> KOHARU)
  app.post('/api/fb-creators/generate-all', async (req, res) => {
    try {
      if (isFbCreatorsRunning()) {
        res.status(409).json({ error: 'Produksi konten kolaborasi Facebook Creator sedang berjalan.' });
        return;
      }
      const projectId = typeof req.body?.projectId === 'string' ? req.body.projectId : undefined;
      const result = await startGenerateAllFacebookContent(projectId);
      res.status(202).json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/fb-creators/posts', (req, res) => {
    const batchId = typeof req.query.batchId === 'string' ? req.query.batchId : undefined;
    res.json(getFbCreatorPostsForBatch(batchId));
  });

  app.get('/api/fb-creators/posts/:postId/image', (req, res) => {
    const row = db.prepare(`SELECT image_path FROM facebook_creator_posts WHERE id = ?`).get(req.params.postId) as
      | { image_path: string | null }
      | undefined;
    if (!row?.image_path || !isPathInsideBase(row.image_path, FB_CREATORS_DIR) || !fs.existsSync(row.image_path)) {
      res.status(404).json({ error: 'Gambar postingan belum tersedia.' });
      return;
    }
    res.sendFile(path.resolve(row.image_path));
  });

  app.patch('/api/fb-creators/posts/:postId', (req, res) => {
    try {
      const { topic, title, caption, ctaText, quoteText, hashtags } = req.body ?? {};
      if (typeof title !== 'string' || typeof caption !== 'string') {
        res.status(400).json({ error: 'Judul dan caption wajib berupa teks.' });
        return;
      }
      const updated = editCreatorPost(req.params.postId, {
        topic: typeof topic === 'string' ? topic : undefined,
        title,
        caption,
        ctaText: typeof ctaText === 'string' ? ctaText : undefined,
        quoteText: typeof quoteText === 'string' ? quoteText : undefined,
        hashtags: Array.isArray(hashtags) || typeof hashtags === 'string' ? hashtags : [],
      });
      res.json({ post: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/fb-creators/posts/:postId/regenerate', async (req, res) => {
    try {
      const rawMode = req.body?.mode;
      const mode: 'all' | 'image' | 'copy' = rawMode === 'image' || rawMode === 'copy' ? rawMode : 'all';
      const updated = await regenerateCreatorPost(req.params.postId, mode);
      res.json({ post: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(/sedang berjalan/i.test(msg) ? 409 : 500).json({ error: msg });
    }
  });

  app.post('/api/fb-creators/posts/:postId/approve', (req, res) => {
    try {
      const updated = approveCreatorPost(req.params.postId);
      res.json({ post: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // 11. System Diagnostics, AI Budget Ledger & Scheduler
  app.get('/api/ai/usage', (_req, res) => {
    const budget = getAiBudgetStatusSnapshot();
    const providers = getFreeImageProviderDiagnostics(false);
    const recentUsage = getRecentAiUsageEntries(50);
    res.json({ budget, providers, recentUsage });
  });

  app.post('/api/ai/budget-recheck', async (_req, res) => {
    try {
      const clearedCount = resetGeminiQuotaFlagsForManualRecheck();
      const models = await discoverFreeGeminiModels(true);
      const imageProviders = getFreeImageProviderDiagnostics(true);
      const budget = getAiBudgetStatusSnapshot(models.join(', '));
      broadcastSse('studio:state', getStudioStateSnapshot(schedulerState));
      res.json({ ok: true, clearedCount, models, budget, imageProviders });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/ai/budget-config', (req, res) => {
    const allowedKeys = new Set([
      'max_text_calls_per_day',
      'max_vision_calls_per_day',
      'max_tts_calls_per_day',
      'max_image_calls_per_day',
      'max_requests_per_project',
    ]);
    const body = (req.body ?? {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(body)) {
      if (allowedKeys.has(k) && typeof v === 'number' && Number.isFinite(v) && v >= 1) {
        setBudgetConfig(k, v);
      }
    }
    const budget = getAiBudgetStatusSnapshot();
    broadcastSse('studio:state', getStudioStateSnapshot(schedulerState));
    res.json({ ok: true, budget });
  });

  app.get('/api/system/diagnostics', async (_req, res) => {
    try {
      const [gemini, imgGen, mediaTools] = await Promise.all([
        verifyGeminiHealth(),
        testImageGeneratorHealth(),
        verifyFfmpegAndFfprobe(),
      ]);

      let sqliteOk = false;
      let sqliteDetail = 'SQLite error';
      try {
        const cnt = db.prepare(`SELECT COUNT(*) AS c FROM agents`).get() as { c: number };
        sqliteOk = cnt.c === 16;
        sqliteDetail = `SQLite node:sqlite aktif (21 tabel termasuk ai_usage_ledger, ${cnt.c}/16 agen)`;
      } catch (err) {
        sqliteDetail = err instanceof Error ? err.message : String(err);
      }

      const totals = db.prepare(`SELECT COUNT(*) AS p FROM projects`).get() as { p: number };
      const rendered = db.prepare(`SELECT COUNT(*) AS r FROM render_jobs WHERE status = 'completed'`).get() as { r: number };
      const checkedAt = nowIso();
      const ttsKeyPresent = Boolean(process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
      const aiBudget = getAiBudgetStatusSnapshot(gemini.model ?? null);

      res.json({
        components: [
          { key: 'gemini', label: 'Gemini Teks & Vision QC', healthy: gemini.ok, detail: gemini.detail, checkedAt },
          { key: 'imageGenerator', label: 'Generator Gambar AI (Gratis)', healthy: imgGen.ok, detail: imgGen.detail, checkedAt },
          {
            key: 'tts',
            label: 'Dubber TTS (Edge -> gTTS -> Gemini TTS)',
            healthy: mediaTools.ffmpeg.ok && ttsKeyPresent,
            detail: ttsKeyPresent
              ? 'Edge TTS -> gTTS -> Gemini TTS (gemini-3.8-flash-lite-tts) siap'
              : 'Edge TTS -> gTTS aktif (GEMINI_API_KEY belum diisi untuk fallback TTS)',
            checkedAt,
          },
          { key: 'ffmpeg', label: 'FFmpeg Encoder', healthy: mediaTools.ffmpeg.ok, detail: mediaTools.ffmpeg.detail, checkedAt },
          { key: 'ffprobe', label: 'FFprobe Verifier', healthy: mediaTools.ffprobe.ok, detail: mediaTools.ffprobe.detail, checkedAt },
          { key: 'sqlite', label: 'Database SQLite (Budget & Studio)', healthy: sqliteOk, detail: sqliteDetail, checkedAt },
          {
            key: 'sse',
            label: 'Server-Sent Events (/api/events)',
            healthy: true,
            detail: `Stream aktif (${getActiveSseClientCount()} klien terhubung)`,
            checkedAt,
          },
        ],
        activeModels: getModelHealthReport(),
        imageProviders: imgGen.providers,
        aiBudget,
        recentAiUsage: getRecentAiUsageEntries(35),
        totalProjects: totals.p,
        totalVideosRendered: rendered.r,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/system/scheduler', (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    const intervalMinutes = Number(req.body?.intervalMinutes ?? 180);
    const updated = configureScheduler(enabled, intervalMinutes);
    res.json({ scheduler: updated });
  });

  // Vite dev middleware or static dist serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KENZIE TECH AI SHORTS STUDIO V2 listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
