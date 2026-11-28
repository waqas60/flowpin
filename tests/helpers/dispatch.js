import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";

/**
 * Dispatches an in-memory HTTP request through an Express app without binding a TCP port.
 */
export function dispatchRequest(app, { method = "GET", url = "/", body = undefined } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new EventEmitter();
    socket.remoteAddress = "127.0.0.1";
    socket.destroy = () => {};

    const req = new PassThrough();
    req.method = method;
    req.url = url;
    req.originalUrl = url;
    req.headers = { host: "localhost" };
    req.socket = socket;
    req.connection = socket;
    req._destroy = (err, cb) => cb(err);

    const headers = {};
    const chunks = [];
    const res = new EventEmitter();
    req.res = res;

    res.statusCode = 200;
    res.headersSent = false;
    res.locals = {};
    res.setHeader = (name, value) => {
      headers[name.toLowerCase()] = value;
    };
    res.getHeader = (name) => headers[name.toLowerCase()];
    res.removeHeader = (name) => {
      delete headers[name.toLowerCase()];
    };
    res.writeHead = (statusCode, statusHeaders) => {
      res.statusCode = statusCode;
      if (statusHeaders) {
        for (const [k, v] of Object.entries(statusHeaders)) {
          res.setHeader(k, v);
        }
      }
      res.headersSent = true;
    };
    res.write = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      res.headersSent = true;
      const rawBody = Buffer.concat(chunks).toString("utf8");
      resolve({
        status: res.statusCode,
        headers,
        body: rawBody ? JSON.parse(rawBody) : null,
      });
    };

    if (body !== undefined) {
      const payload = typeof body === "string" ? body : JSON.stringify(body);
      req.headers["content-type"] = "application/json";
      req.headers["content-length"] = String(Buffer.byteLength(payload));
      req.end(payload);
    } else {
      req.end();
    }

    app.handle(req, res, (err) => {
      if (err) reject(err);
    });
  });
}
