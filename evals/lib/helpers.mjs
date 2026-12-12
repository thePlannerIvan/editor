import { request } from 'node:http';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';

export function createReporter() {
  const results = [];
  let failures = 0;

  function check(name, condition, detail) {
    const ok = Boolean(condition);
    results.push({ name, ok, detail });
    if (!ok) failures += 1;
    console.log(`${ok ? '✓' : '✗'} ${name}${detail && !ok ? `\n    → ${detail}` : ''}`);
  }

  function equal(name, actual, expected) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    check(name, a === e, `期望 ${e}，实际 ${a}`);
  }

  function summary() {
    return { total: results.length, failures, results };
  }

  return { check, equal, summary };
}

export function httpJson(method, url, body) {
  return new Promise((resolvePromise, rejectPromise) => {
    const parsed = new URL(url);
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8');
    const req = request({
      hostname: parsed.hostname, port: parsed.port, path: parsed.pathname + parsed.search,
      method, headers: payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {},
      timeout: 5000,
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolvePromise({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8'), headers: res.headers }));
    });
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.on('error', rejectPromise);
    if (payload) req.write(payload);
    req.end();
  });
}

export function httpText(url) {
  return new Promise((resolvePromise, rejectPromise) => {
    const parsed = new URL(url);
    const req = request({ hostname: parsed.hostname, port: parsed.port, path: parsed.pathname + parsed.search, method: 'GET', timeout: 5000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        resolvePromise(httpText(new URL(res.headers.location, url).href));
        return;
      }
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolvePromise({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('timeout', () => req.destroy(new Error('请求超时')));
    req.on('error', rejectPromise);
    req.end();
  });
}

export async function waitFor(predicate, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = predicate();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`等超时：${label}`);
}

export async function loadPlaywright() {
  const req = createRequire(import.meta.url);
  if (process.env.PLAYWRIGHT_MODULE_PATH) {
    return req(process.env.PLAYWRIGHT_MODULE_PATH);
  }
  try {
    return req('playwright');
  } catch {
    const cleanEnv = { ...process.env };
    delete cleanEnv.npm_config_prefix;
    delete cleanEnv.NPM_CONFIG_PREFIX;
    const globalRoot = execSync('npm root -g', { encoding: 'utf8', env: cleanEnv }).trim();
    return req(join(globalRoot, 'playwright'));
  }
}
