const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { ALLOWED_CATEGORIES, createExpenseStore } = require('./store');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const MAX_BODY_BYTES = 64 * 1024;

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body too large.'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload.'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function serveStaticFile(publicDir, reqPath, res) {
  const safeRelative = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const resolved = path.resolve(publicDir, safeRelative);
  if (!resolved.startsWith(path.resolve(publicDir))) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  fs.readFile(resolved, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        sendJson(res, 404, { error: 'Not found' });
        return;
      }
      sendJson(res, 500, { error: 'Failed to read static asset' });
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': content.length,
    });
    res.end(content);
  });
}

/**
 * Creates the HTTP request handler for the expense tracker API and static UI.
 * @param {{ dataFile?: string, publicDir?: string }} [options]
 */
function createRequestHandler(options = {}) {
  const dataFile =
    options.dataFile ||
    process.env.DATA_FILE ||
    path.join(__dirname, '..', 'data', 'expenses.json');
  const publicDir = options.publicDir || path.join(__dirname, '..', 'public');
  const store = createExpenseStore(dataFile);

  return async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const pathname = url.pathname;
    const method = req.method || 'GET';

    try {
      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, { status: 'ok', categories: ALLOWED_CATEGORIES });
        return;
      }

      if (pathname === '/api/expenses' && method === 'GET') {
        sendJson(res, 200, { expenses: store.list(), categories: ALLOWED_CATEGORIES });
        return;
      }

      if (pathname === '/api/expenses' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = store.create(body);
        if (!result.ok) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, result.status, { expense: result.data });
        return;
      }

      const itemMatch = pathname.match(/^\/api\/expenses\/([^/]+)$/);
      if (itemMatch) {
        const id = decodeURIComponent(itemMatch[1]);
        if (method === 'PUT' || method === 'PATCH') {
          const body = await readJsonBody(req);
          const result = store.update(id, body);
          if (!result.ok) {
            sendJson(res, result.status, { error: result.error });
            return;
          }
          sendJson(res, result.status, { expense: result.data });
          return;
        }

        if (method === 'DELETE') {
          const result = store.remove(id);
          if (!result.ok) {
            sendJson(res, result.status, { error: result.error });
            return;
          }
          sendJson(res, result.status, { deleted: result.data });
          return;
        }
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'API route not found' });
        return;
      }

      if (method === 'GET' || method === 'HEAD') {
        serveStaticFile(publicDir, pathname, res);
        return;
      }

      sendJson(res, 405, { error: 'Method not allowed' });
    } catch (err) {
      const status = err.statusCode || 500;
      sendJson(res, status, { error: err.message || 'Internal server error' });
    }
  };
}

/**
 * Creates an HTTP server for the expense tracker API and static UI.
 * @param {{ dataFile?: string, publicDir?: string }} [options]
 */
function createAppServer(options = {}) {
  return http.createServer(createRequestHandler(options));
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 2000;
  const host = process.env.HOST || '127.0.0.1';
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`Expense Tracker running at http://${host}:${port}`);
  });
}

module.exports = {
  createRequestHandler,
  createAppServer,
};
