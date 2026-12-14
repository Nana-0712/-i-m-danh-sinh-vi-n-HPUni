/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getArgValue(flag: string): string | undefined {
  const eqPrefix = `${flag}=`;
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg.startsWith(eqPrefix)) return arg.slice(eqPrefix.length);
    if (arg === flag && i + 1 < process.argv.length) return process.argv[i + 1];
  }
  return undefined;
}

const cliPort = Number(getArgValue('--port'));
const PORT = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT || 3000);
const HOST = getArgValue('--host') || '0.0.0.0';
const FACE_SERVER_PORT = Number(process.env.FACE_SERVER_PORT || 8787);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 5;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function maskEmailAddress(email: string): string {
  const [localPart, domain] = email.split('@');
  if (!localPart || !domain) return email;
  if (localPart.length <= 2) return `${localPart[0] || '*'}*@${domain}`;
  return `${localPart.slice(0, 2)}***${localPart.slice(-1)}@${domain}`;
}

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_LIMIT_MAX) {
    return false;
  }
  bucket.count += 1;
  return true;
}

function proxyToFaceServer(req: express.Request, res: express.Response) {
  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: FACE_SERVER_PORT,
      path: req.originalUrl,
      method: req.method,
      headers: {
        ...req.headers,
        host: `127.0.0.1:${FACE_SERVER_PORT}`,
      },
    },
    (proxyRes) => {
      res.status(proxyRes.statusCode || 502);
      for (const [key, val] of Object.entries(proxyRes.headers)) {
        if (val !== undefined) {
          res.setHeader(key, val);
        }
      }
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.status(502).json({
        ok: false,
        detail: 'Không kết nối được tới Face Server (cổng 8787).',
      });
    }
  });

  req.pipe(proxyReq);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.post(
    '/api/auth/forgot-password',
    express.json({ limit: '100kb' }),
    async (req, res) => {
      try {
        const originHeader = req.get('origin');
        const rawHostHeader = req.get('x-forwarded-host') || req.get('host') || '';
        const hostHeader = rawHostHeader.split(',')[0].trim().toLowerCase().replace(/:(80|443)$/, '');
        if (originHeader && hostHeader) {
          try {
            const parsedOrigin = new URL(originHeader);
            const normalizedOriginHost = parsedOrigin.host.toLowerCase().replace(/:(80|443)$/, '');
            if (normalizedOriginHost !== hostHeader) {
              return res.status(403).json({
                ok: false,
                message: 'Yêu cầu không hợp lệ do khác nguồn gốc truy cập.',
              });
            }
          } catch {
            return res.status(403).json({
              ok: false,
              message: 'Origin không hợp lệ.',
            });
          }
        }

        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const role = body.role === 'STUDENT' || body.role === 'LECTURER' ? body.role : '';
        const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : '';
        const accountName = typeof body.accountName === 'string' ? body.accountName.trim() : '';
        const email = typeof body.email === 'string' ? body.email.trim() : '';
        const recoveredPassword =
          typeof body.recoveredPassword === 'string' ? body.recoveredPassword : '';

        if (!role || !accountId || !accountName || !email || !recoveredPassword) {
          return res.status(400).json({
            ok: false,
            message: 'Thiếu thông tin tài khoản hoặc Gmail nhận mật khẩu.',
          });
        }

        if (
          accountId.length > 64 ||
          accountName.length > 160 ||
          email.length > 200 ||
          recoveredPassword.length > 128 ||
          /[\r\n]/.test(email) ||
          /[\r\n]/.test(accountId) ||
          !EMAIL_RE.test(email)
        ) {
          return res.status(400).json({
            ok: false,
            message: 'Địa chỉ Gmail hoặc thông tin tài khoản không hợp lệ.',
          });
        }

        const rateKey = `${req.ip || 'local'}:${accountId.toUpperCase()}`;
        if (!checkRateLimit(rateKey)) {
          return res.status(429).json({
            ok: false,
            message: 'Bạn đã gửi quá nhiều yêu cầu khôi phục mật khẩu. Vui lòng thử lại sau 10 phút.',
          });
        }

        const smtpHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
        const smtpPort = Number(process.env.SMTP_PORT || 465);
        const smtpUser = (process.env.SMTP_USER || '').trim();
        const rawSmtpPass = process.env.SMTP_PASS || '';
        const smtpPass = smtpHost.toLowerCase().includes('gmail')
          ? rawSmtpPass.replace(/\s+/g, '')
          : rawSmtpPass.trim();
        const smtpFrom = (process.env.SMTP_FROM || smtpUser).trim();

        if (!smtpUser || !smtpPass) {
          return res.status(503).json({
            ok: false,
            code: 'SMTP_NOT_CONFIGURED',
            message:
              'Hệ thống chưa cấu hình tài khoản Gmail gửi thư (SMTP_USER / SMTP_PASS). Vui lòng thiết lập App Password trong Secrets hoặc .env để gửi email.',
          });
        }

        const roleLabel = role === 'STUDENT' ? 'Sinh viên' : 'Giảng viên';
        const safeName = escapeHtml(accountName);
        const safeId = escapeHtml(accountId);
        const safeRole = escapeHtml(roleLabel);
        const safePassword = escapeHtml(recoveredPassword);

        const mailOptions = {
          from: `"eHPUni Attendance Portal" <${smtpFrom}>`,
          to: email,
          subject: `[eHPUni] Khôi phục mật khẩu tài khoản ${accountId}`,
          text: [
            `Xin chào ${accountName},`,
            '',
            `Hệ thống Quản lý Đào tạo & Chuyên cần Trường Đại học Hải Phòng (eHPUni) đã nhận được yêu cầu khôi phục mật khẩu cho tài khoản ${roleLabel} (${accountId}).`,
            '',
            `Mật khẩu hiện tại của bạn là: ${recoveredPassword}`,
            '',
            'Vui lòng đăng nhập và đổi mật khẩu mới để đảm bảo an toàn tài khoản.',
          ].join('\n'),
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
              <div style="background: #1e3a8a; color: #ffffff; padding: 20px 24px;">
                <h2 style="margin: 0; font-size: 16px; letter-spacing: 0.5px;">TRƯỜNG ĐẠI HỌC HẢI PHÒNG — eHPUni</h2>
                <p style="margin: 4px 0 0; font-size: 12px; color: #bfdbfe;">Thông báo khôi phục mật khẩu tài khoản</p>
              </div>
              <div style="padding: 24px; color: #1e293b; font-size: 14px; line-height: 1.6;">
                <p style="margin-top: 0;">Xin chào <strong>${safeName}</strong>,</p>
                <p>Hệ thống đã nhận yêu cầu xem lại mật khẩu cho tài khoản <strong>${safeRole}</strong> mã số <strong>${safeId}</strong>.</p>
                <div style="margin: 18px 0; padding: 14px 18px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px;">
                  <div style="font-size: 12px; color: #64748b; text-transform: uppercase; font-weight: bold;">Mật khẩu tài khoản hiện tại</div>
                  <div style="margin-top: 6px; font-family: monospace; font-size: 18px; font-weight: bold; color: #0f172a;">${safePassword}</div>
                </div>
                <p style="font-size: 12px; color: #64748b; margin-bottom: 0;">Vì lý do bảo mật, bạn nên đăng nhập vào cổng thông tin và thay đổi mật khẩu nếu phát hiện truy cập bất thường.</p>
              </div>
            </div>
          `,
        };

        const createMailer = (portNum: number, secureMode: boolean) =>
          nodemailer.createTransport({
            host: smtpHost,
            port: portNum,
            secure: secureMode,
            requireTLS: !secureMode,
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 15000,
            auth: {
              user: smtpUser,
              pass: smtpPass,
            },
          });

        try {
          await createMailer(smtpPort, smtpPort === 465).sendMail(mailOptions);
        } catch (primaryErr: any) {
          const code = primaryErr?.code || '';
          const shouldFallback587 =
            smtpPort === 465 &&
            (code === 'ECONNECTION' || code === 'ETIMEDOUT' || code === 'ESOCKET' || code === 'ECONNREFUSED');
          if (!shouldFallback587) throw primaryErr;
          await createMailer(587, false).sendMail(mailOptions);
        }

        return res.json({
          ok: true,
          maskedEmail: maskEmailAddress(email),
        });
      } catch (err: any) {
        const errCode = err?.code || '';
        const responseCode = err?.responseCode;
        console.error('[forgot-password] Send email failed:', errCode || 'UNKNOWN', responseCode || '');

        if (errCode === 'EAUTH' || responseCode === 535 || responseCode === 534) {
          return res.status(502).json({
            ok: false,
            code: 'SMTP_AUTH_FAILED',
            message:
              'Xác thực Gmail SMTP thất bại. Vui lòng kiểm tra lại SMTP_USER và Mật khẩu ứng dụng (App Password 16 ký tự) trong Secrets hoặc .env.',
          });
        }

        return res.status(502).json({
          ok: false,
          code: errCode || 'SMTP_SEND_FAILED',
          message: 'Không thể gửi email tới Gmail vào lúc này. Vui lòng kiểm tra cấu hình SMTP hoặc kết nối mạng.',
        });
      }
    }
  );

  // Forward remaining Face Server API & upload routes to Python FastAPI backend
  app.use('/api', proxyToFaceServer);
  app.use('/uploads', proxyToFaceServer);

  const httpServer = http.createServer(app);
  let viteInstance: Awaited<ReturnType<typeof createViteServer>> | null = null;

  if (process.env.NODE_ENV !== 'production') {
    const hmrEnabled = process.env.DISABLE_HMR !== 'true';
    const vitePromise = createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrEnabled ? { server: httpServer } : false,
        ws: hmrEnabled ? undefined : false,
      },
      appType: 'spa',
    }).then((vite) => {
      viteInstance = vite;
      return vite;
    });

    app.use(async (req, res, next) => {
      try {
        const vite = viteInstance ?? (await vitePromise);
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(PORT, HOST, () => {
      console.log(`Server listening on http://${HOST}:${PORT}`);
      resolve();
    });
  });

  const shutdown = async () => {
    try {
      if (viteInstance) {
        await viteInstance.close();
      }
    } catch {
      // ignore close errors during shutdown
    }
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
