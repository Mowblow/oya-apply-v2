import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { extractBearerToken, verifyFirebaseUser } from './server/authVerify.ts';
import {
  handleCheckAdminAccess,
  handleGetAdminDashboard,
  handlePatchAdminFeedback,
} from './server/adminService.ts';
import { handleExtractRequest, type ExtractRequestBody } from './server/extract.ts';
import {
  handleAppliedByToken,
  handleGetAppliedUpdates,
  handleSendDueReminders,
  handleSendTestReminder,
  handleSyncReminders,
  handleUnsubscribeByToken,
  type SyncRequestBody,
} from './server/remindersService.ts';

function resolveRequestOrigin(req: express.Request): string {
  const host = req.get('host');
  if (!host) return 'http://localhost:3000';
  return `${req.protocol}://${host}`;
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: false }));

  // Fallback for Share Target POST when service worker is not yet controlling
  app.post('/share', (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title : '';
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    const url = typeof req.body?.url === 'string' ? req.body.url : '';
    const params = new URLSearchParams();
    if (title) params.set('title', title);
    if (text) params.set('text', text);
    if (url) params.set('url', url);
    const qs = params.toString();
    res.redirect(303, qs ? `/tracker?${qs}` : '/tracker');
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/extract', async (req, res) => {
    try {
      const body = (req.body || {}) as ExtractRequestBody;
      const authHeader = req.headers.authorization;
      const result = await handleExtractRequest(body, authHeader);
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error('[extract] Unhandled route error:', err);
      res.status(500).json({ ok: false, message: 'Could not read that post right now.' });
    }
  });

  app.post('/api/reminders/sync', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = token ? await verifyFirebaseUser(token) : null;
      if (!user) {
        res.status(401).json({ ok: false, message: 'Sign in required.' });
        return;
      }
      const result = await handleSyncReminders(user, (req.body || {}) as SyncRequestBody);
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error('[reminders/sync] Unhandled route error:', err);
      res.status(200).json({ ok: false, dbConfigured: true, dbReachable: false });
    }
  });

  app.get('/api/reminders/applied-updates', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = token ? await verifyFirebaseUser(token) : null;
      if (!user) {
        res.status(401).json({ ok: false, message: 'Sign in required.' });
        return;
      }
      const result = await handleGetAppliedUpdates(user);
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error('[reminders/applied-updates] Unhandled route error:', err);
      res.status(200).json({ ok: false, dbConfigured: true, dbReachable: false, appliedOpportunityIds: [] });
    }
  });

  app.post('/api/reminders/test', async (req, res) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      const user = token ? await verifyFirebaseUser(token) : null;
      if (!user) {
        res.status(401).json({ ok: false, message: 'Sign in required.' });
        return;
      }
      const result = await handleSendTestReminder(
        user,
        (req.body || {}) as {
          opportunityId?: string;
          toEmail?: string;
          user?: SyncRequestBody['user'];
          opportunity?: SyncRequestBody['opportunity'];
        },
        resolveRequestOrigin(req),
        token ?? undefined
      );
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error('[reminders/test] Unhandled route error:', err);
      res.status(503).json({ ok: false, message: 'Could not reach the reminders service right now.' });
    }
  });

  app.post('/api/send-reminders', async (req, res) => {
    try {
      const result = await handleSendDueReminders(
        req.header('x-cron-secret'),
        resolveRequestOrigin(req)
      );
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error('[send-reminders] Unhandled route error:', err);
      res.status(503).json({ ok: false, message: 'Could not process due reminders right now.' });
    }
  });

  app.get('/api/applied', async (req, res) => {
    try {
      const token = typeof req.query.token === 'string' ? req.query.token : '';
      const result = await handleAppliedByToken(token, resolveRequestOrigin(req));
      res.status(result.status).type('html').send(result.html);
    } catch (err) {
      console.error('[applied] Unhandled route error:', err);
      res.status(503).type('text/plain').send('Could not update reminder right now.');
    }
  });

  app.get('/api/unsubscribe', async (req, res) => {
    try {
      const token = typeof req.query.token === 'string' ? req.query.token : '';
      const result = await handleUnsubscribeByToken(token, resolveRequestOrigin(req));
      res.status(result.status).type('html').send(result.html);
    } catch (err) {
      console.error('[unsubscribe] Unhandled route error:', err);
      res.status(503).type('text/plain').send('Could not unsubscribe right now.');
    }
  });

  app.get('/api/admin/check', async (req, res) => {
    try {
      const result = await handleCheckAdminAccess(req.headers.authorization);
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error('[admin/check] Unhandled route error:', err);
      res.status(500).json({
        ok: false,
        isAdmin: false,
        reason: 'server_error',
        message: 'Could not verify admin access right now.',
      });
    }
  });

  app.get('/api/admin/dashboard', async (req, res) => {
    try {
      const tz = typeof req.query.tz === 'string' ? req.query.tz : undefined;
      const result = await handleGetAdminDashboard(req.headers.authorization, tz);
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error('[admin/dashboard] Unhandled route error:', err);
      res.status(500).json({
        ok: false,
        reason: 'server_error',
        message: 'Could not load admin dashboard.',
      });
    }
  });

  app.patch('/api/admin/feedback/:id', async (req, res) => {
    try {
      const result = await handlePatchAdminFeedback(
        req.headers.authorization,
        req.params.id,
        req.body
      );
      res.status(result.status).json(result.payload);
    } catch (err) {
      console.error('[admin/feedback] Unhandled route error:', err);
      res.status(500).json({
        ok: false,
        reason: 'server_error',
        message: 'Could not update feedback.',
      });
    }
  });

  app.use((
    err: { type?: string; status?: number; message?: string },
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (err?.type === 'entity.too.large' || err?.status === 413) {
      res.status(413).json({
        ok: false,
        message: 'Your screenshots are too large to upload (over 10 MB total). Remove one or use smaller images.',
        error: err.message || 'PayloadTooLargeError: request entity too large',
        model: 'gemini-4-hydrogen',
        loggedByServer: false,
      });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({
        ok: false,
        message: 'Could not read the uploaded request.',
        error: err.message || 'Invalid JSON body',
        model: 'gemini-4-hydrogen',
        loggedByServer: false,
      });
      return;
    }
    next(err);
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    const rawIndexHtml = fs.existsSync(indexHtmlPath)
      ? fs.readFileSync(indexHtmlPath, 'utf8')
      : '';

    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res) => {
      if (!rawIndexHtml) {
        res.sendFile(indexHtmlPath);
        return;
      }
      const configuredBase = process.env.APP_URL?.trim().replace(/\/+$/, '');
      const origin = configuredBase || resolveRequestOrigin(req);
      const html = rawIndexHtml
        .replace(
          '<meta property="og:url" content="/" />',
          `<meta property="og:url" content="${origin}/" />`
        )
        .replace(
          '<meta property="og:image" content="/og-image.png" />',
          `<meta property="og:image" content="${origin}/og-image.png" />`
        )
        .replace(
          '<meta name="twitter:image" content="/og-image.png" />',
          `<meta name="twitter:image" content="${origin}/og-image.png" />`
        );
      res.type('html').send(html);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Oya Apply server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
