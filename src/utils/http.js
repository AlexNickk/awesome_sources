/**
 * Resilient HTTP client with timeouts, standard User-Agent, and error wrapping.
 */

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export async function fetchWithTimeout(url, opts = {}) {
  const timeoutMs = opts.timeoutMs || 8000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const headers = {
    'User-Agent': DEFAULT_USER_AGENT,
    Accept: 'application/json, text/html, */*',
    ...(opts.headers || {}),
  };

  try {
    const res = await fetch(url, {
      ...opts,
      headers,
      signal: controller.signal,
    });
    return res;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function fetchJson(url, opts = {}) {
  const res = await fetchWithTimeout(url, opts);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return res.json();
}

export async function fetchHtml(url, opts = {}) {
  const res = await fetchWithTimeout(url, opts);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return res.text();
}
