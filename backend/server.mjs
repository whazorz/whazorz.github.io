/**
 * WHAZORZ GRAPHICS — From-Scratch Zero-Dependency Contact Server (Node.js + TLS SMTP)
 *
 * Serves the static portfolio and handles POST /api/contact directly over Gmail SMTP (port 465).
 * No npm packages or third-party form services required.
 *
 * Required environment variables for sending live mail:
 *   GMAIL_USER=whazorz.design@gmail.com
 *   GMAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx   (Google Account -> Security -> App passwords)
 * Optional:
 *   TARGET_EMAIL=whazorz.design@gmail.com
 *   PORT=3000
 *   CORS_ORIGIN=*
 */

import http from "node:http";
import net from "node:net";
import tls from "node:tls";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".bmp": "image/bmp",
  ".jfif": "image/jpeg"
};

export function loadDotEnv(baseDir = ROOT_DIR) {
  const candidates = [path.join(baseDir, ".env"), path.join(__dirname, ".env")];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eqIdx = line.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

export function sanitizeHeader(value) {
  return String(value || "").replace(/[\r\n]+/g, " ").trim();
}

export function encodeHeaderUtf8(value) {
  const clean = sanitizeHeader(value);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

export function dotStuff(bodyText) {
  return String(bodyText || "")
    .replace(/\r?\n/g, "\r\n")
    .replace(/^\./gm, "..");
}

function isValidEmail(email) {
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) && !/[\r\n]/.test(email);
}

export function sendSmtpMail({
  host = "smtp.gmail.com",
  port = 465,
  user,
  pass,
  to,
  replyTo,
  subject,
  text,
  rejectUnauthorized = true,
  timeoutMs = 15000
}) {
  return new Promise((resolve, reject) => {
    if (!user || !pass) {
      reject(new Error("Missing GMAIL_USER or GMAIL_APP_PASSWORD."));
      return;
    }
    if (!isValidEmail(user) || !isValidEmail(to) || !isValidEmail(replyTo)) {
      reject(new Error("Invalid email address in SMTP envelope."));
      return;
    }

    const tlsOptions = { host, port, rejectUnauthorized };
    if (!net.isIP(host)) tlsOptions.servername = host;
    const socket = tls.connect(tlsOptions);
    let settled = false;
    let buffer = "";
    let waitQueue = [];

    const finish = err => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };

    socket.setTimeout(timeoutMs, () => {
      finish(new Error("SMTP connection timed out."));
    });

    socket.on("error", err => finish(err));

    socket.on("close", hadError => {
      if (!settled) {
        finish(new Error(hadError ? "SMTP connection closed due to error." : "SMTP connection closed unexpectedly."));
      }
    });

    socket.on("data", chunk => {
      buffer += chunk.toString("utf8");
      while (true) {
        const nlIdx = buffer.indexOf("\r\n");
        if (nlIdx === -1) break;
        const line = buffer.slice(0, nlIdx);
        buffer = buffer.slice(nlIdx + 2);
        const match = line.match(/^(\d{3})([ -])(.*)$/);
        if (!match) continue;
        if (match[2] === " " && waitQueue.length > 0) {
          const waiter = waitQueue.shift();
          waiter.resolve({ code: Number(match[1]), line });
        }
      }
    });

    const readReply = expectedCode =>
      new Promise((res, rej) => {
        waitQueue.push({
          resolve: reply => {
            if (reply.code !== expectedCode) {
              rej(new Error(`SMTP expected ${expectedCode}, got ${reply.code}: ${reply.line}`));
            } else {
              res(reply);
            }
          }
        });
      });

    const sendCommand = async (cmd, expectedCode) => {
      const replyPromise = readReply(expectedCode);
      socket.write(cmd);
      return replyPromise;
    };

    (async () => {
      await readReply(220);
      await sendCommand("EHLO localhost\r\n", 250);
      await sendCommand("AUTH LOGIN\r\n", 334);
      await sendCommand(`${Buffer.from(user, "utf8").toString("base64")}\r\n`, 334);
      await sendCommand(`${Buffer.from(pass, "utf8").toString("base64")}\r\n`, 235);
      await sendCommand(`MAIL FROM:<${user}>\r\n`, 250);
      await sendCommand(`RCPT TO:<${to}>\r\n`, 250);
      await sendCommand("DATA\r\n", 354);

      const safeReplyTo = sanitizeHeader(replyTo);
      const safeTo = sanitizeHeader(to);
      const safeUser = sanitizeHeader(user);
      const message = [
        `From: "WHAZORZ Portfolio" <${safeUser}>`,
        `To: ${safeTo}`,
        `Reply-To: ${safeReplyTo}`,
        `Subject: ${encodeHeaderUtf8(subject)}`,
        `Date: ${new Date().toUTCString()}`,
        "MIME-Version: 1.0",
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: 8bit",
        "",
        dotStuff(text),
        ""
      ].join("\r\n");

      await sendCommand(`${message}.\r\n`, 250);
      await sendCommand("QUIT\r\n", 221);
      finish(null);
    })().catch(finish);
  });
}

function sendJson(res, statusCode, payload, corsOrigin) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": corsOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept"
  });
  res.end(body);
}

function readRequestBody(req, maxBytes = 32768) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on("data", chunk => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Request payload too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function serveStatic(req, res, urlPath, rootDir) {
  const cleanRel = urlPath === "/" ? "index.html" : decodeURIComponent(urlPath).replace(/^\/+/, "");
  const normalizedRel = cleanRel.replace(/\\/g, "/");

  if (
    !normalizedRel ||
    normalizedRel.startsWith("backend/") ||
    normalizedRel === "backend" ||
    normalizedRel.startsWith(".git") ||
    normalizedRel.startsWith(".env")
  ) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const targetPath = path.resolve(rootDir, normalizedRel);
  if (!targetPath.startsWith(rootDir + path.sep) && targetPath !== rootDir) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  if (!fs.existsSync(targetPath)) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const stat = fs.statSync(targetPath);
  if (stat.isDirectory()) {
    if (normalizedRel === "images" || normalizedRel.startsWith("images/")) {
      const entries = fs.readdirSync(targetPath, { withFileTypes: true });
      const links = entries
        .map(entry => {
          const suffix = entry.isDirectory() ? "/" : "";
          return `<a href="${encodeURIComponent(entry.name)}${suffix}">${entry.name}${suffix}</a>`;
        })
        .join("\n");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!DOCTYPE html><html><body>${links}</body></html>`);
      return;
    }
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  const ext = path.extname(targetPath).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
  fs.createReadStream(targetPath).pipe(res);
}

export function createAppServer(options = {}) {
  const rootDir = options.rootDir || ROOT_DIR;
  const targetEmail = options.targetEmail || process.env.TARGET_EMAIL || "whazorz.design@gmail.com";
  const gmailUser = options.gmailUser || process.env.GMAIL_USER || targetEmail;
  const gmailAppPassword = (options.gmailAppPassword ?? process.env.GMAIL_APP_PASSWORD ?? "").replace(/\s+/g, "");
  const smtpHost = options.smtpHost || process.env.SMTP_HOST || "smtp.gmail.com";
  const smtpPort = Number(options.smtpPort || process.env.SMTP_PORT || 465);
  const rejectUnauthorized = options.rejectUnauthorized ?? true;
  const corsOrigin = options.corsOrigin || process.env.CORS_ORIGIN || "*";
  const mailer = options.mailer || sendSmtpMail;

  return http.createServer(async (req, res) => {
    const urlPath = (req.url || "/").split("?")[0];

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": corsOrigin,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Accept"
      });
      res.end();
      return;
    }

    if (req.method === "GET" && (urlPath === "/health" || urlPath === "/api/contact")) {
      sendJson(res, 200, { ok: true, configured: Boolean(gmailAppPassword) }, corsOrigin);
      return;
    }

    if (req.method === "POST" && (urlPath === "/api/contact" || urlPath === "/")) {
      try {
        const rawBody = await readRequestBody(req);
        const data = JSON.parse(rawBody || "{}");

        const name = String(data.name || "").trim().slice(0, 160);
        const email = String(data.email || "").trim().slice(0, 254);
        const designType = String(data.design_type || "Design Request").trim().slice(0, 120);
        const budget = String(data.budget || "Flexible").trim().slice(0, 120);
        const brief = String(data.brief || "").trim().slice(0, 8000);

        if (!name) {
          sendJson(res, 400, { ok: false, error: "Enter your name or studio name." }, corsOrigin);
          return;
        }
        if (!isValidEmail(email)) {
          sendJson(res, 400, { ok: false, error: "Enter a valid reply email address." }, corsOrigin);
          return;
        }
        if (!brief) {
          sendJson(res, 400, { ok: false, error: "Describe your design idea or project brief." }, corsOrigin);
          return;
        }
        if (!gmailAppPassword) {
          sendJson(
            res,
            503,
            {
              ok: false,
              error: "Server mail credentials are not set (missing GMAIL_APP_PASSWORD)."
            },
            corsOrigin
          );
          return;
        }

        const subject = `[Design Request] ${designType} — Budget: ${budget}`;
        const text = [
          "New design request from WHAZORZ GRAPHICS:",
          "",
          `Name: ${name}`,
          `Reply Email: ${email}`,
          `Design Type: ${designType}`,
          `Overall Budget: ${budget}`,
          "",
          "Project Brief:",
          brief
        ].join("\n");

        await mailer({
          host: smtpHost,
          port: smtpPort,
          user: gmailUser,
          pass: gmailAppPassword,
          to: targetEmail,
          replyTo: email,
          subject,
          text,
          rejectUnauthorized
        });

        sendJson(res, 200, { ok: true, message: "Request sent." }, corsOrigin);
      } catch (err) {
        const isJsonErr = err instanceof SyntaxError;
        sendJson(
          res,
          isJsonErr ? 400 : 500,
          { ok: false, error: err && err.message ? err.message : "Failed to send email." },
          corsOrigin
        );
      }
      return;
    }

    if (req.method === "GET") {
      serveStatic(req, res, urlPath, rootDir);
      return;
    }

    res.writeHead(405);
    res.end("Method Not Allowed");
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadDotEnv();
  const port = Number(process.env.PORT || 3000);
  const server = createAppServer();
  server.listen(port, () => {
    console.log(`WHAZORZ contact server running at http://localhost:${port}`);
  });
}
