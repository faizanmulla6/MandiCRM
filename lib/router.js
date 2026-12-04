const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.csv': 'text/csv; charset=utf-8',
};

function createApp() {
  const middlewares = [];
  const routes = [];

  function use(fn) {
    middlewares.push(fn);
  }

  function addRoute(method, pattern, ...handlers) {
    const keys = [];
    const regexStr = pattern
      .replace(/\/:([^/]+)/g, (_m, k) => {
        keys.push(k);
        return '/([^/]+)';
      })
      .replace(/\//g, '\\/');
    const regex = new RegExp(`^${regexStr}$`);
    routes.push({ method: method.toUpperCase(), regex, keys, handlers });
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      const maxBytes = 50 * 1024 * 1024; // 50MB max (for DB restore)
      req.on('data', (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          reject(new Error('Request payload too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  async function handler(req, res) {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    req.path = parsedUrl.pathname;
    req.query = Object.fromEntries(parsedUrl.searchParams.entries());
    req.params = {};
    req.body = {};

    res.status = (code) => {
      res.statusCode = code;
      return res;
    };
    res.json = (obj) => {
      if (!res.headersSent) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      res.end(JSON.stringify(obj));
    };
    res.send = (data, contentType = 'text/html; charset=utf-8') => {
      if (!res.headersSent && !res.getHeader('Content-Type')) {
        res.setHeader('Content-Type', contentType);
      }
      res.end(data);
    };

    try {
      if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
        const raw = await readBody(req);
        req.rawBody = raw;
        const ct = (req.headers['content-type'] || '').toLowerCase();
        if (ct.includes('application/json') && raw.length > 0) {
          try {
            req.body = JSON.parse(raw.toString('utf8'));
          } catch (_) {
            return res.status(400).json({ error: 'Invalid JSON body' });
          }
        }
      }

      // Run global middlewares
      for (const mw of middlewares) {
        let nextCalled = false;
        await new Promise((resolve, reject) => {
          try {
            const ret = mw(req, res, (err) => {
              if (err) return reject(err);
              nextCalled = true;
              resolve();
            });
            if (ret && typeof ret.then === 'function') {
              ret.then(() => { if (!nextCalled && res.writableEnded) resolve(); }).catch(reject);
            } else if (res.writableEnded) {
              resolve();
            }
          } catch (e) {
            reject(e);
          }
        });
        if (res.writableEnded) return;
      }

      // Match route
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = req.path.match(r.regex);
        if (!m) continue;
        r.keys.forEach((k, idx) => {
          req.params[k] = decodeURIComponent(m[idx + 1]);
        });
        for (const h of r.handlers) {
          let nextCalled = false;
          await new Promise((resolve, reject) => {
            try {
              const ret = h(req, res, (err) => {
                if (err) return reject(err);
                nextCalled = true;
                resolve();
              });
              if (ret && typeof ret.then === 'function') {
                ret.then(() => { if (!nextCalled) resolve(); }).catch(reject);
              } else if (!nextCalled && res.writableEnded) {
                resolve();
              } else if (h.length < 3) {
                resolve();
              }
            } catch (e) {
              reject(e);
            }
          });
          if (res.writableEnded) return;
        }
        return;
      }

      // Not found
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API endpoint not found' });
      }
      res.status(404).send('Not Found', 'text/plain');
    } catch (err) {
      console.error('Request error:', err);
      if (!res.writableEnded) {
        res.status(500).json({ error: err.message || 'Internal server error' });
      }
    }
  }

  function serveStatic(publicDir) {
    return (req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/api/')) return next();
      let rel = req.path === '/' ? '/index.html' : req.path;
      const safePath = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
      const fullPath = path.join(publicDir, safePath);
      if (!fullPath.startsWith(publicDir)) return next();
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const ext = path.extname(fullPath).toLowerCase();
        res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-cache');
        fs.createReadStream(fullPath).pipe(res);
        return;
      }
      next();
    };
  }

  return {
    use,
    get: (p, ...h) => addRoute('GET', p, ...h),
    post: (p, ...h) => addRoute('POST', p, ...h),
    put: (p, ...h) => addRoute('PUT', p, ...h),
    delete: (p, ...h) => addRoute('DELETE', p, ...h),
    serveStatic,
    handler,
  };
}

module.exports = { createApp };
