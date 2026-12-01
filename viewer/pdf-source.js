export function parsePdfSource(href, { remoteOnly = false } = {}) {
  // DNR appends the whole source URL raw. The handoff and the local file
  // interceptor encode it, so decode only when a scheme is absent.
  const index = href.indexOf('?file=');
  if (index < 0) return null;
  const file = href.slice(index + 6);
  try {
    const source = /^(https?|file):/i.test(file) ? file : decodeURIComponent(file);
    const base = new URL(href);
    // Keep root-relative fixtures usable when the editor runs on the dev server.
    const fixture = !remoteOnly && /^https?:$/.test(base.protocol) && /^\/(?![/\\])/.test(source);
    const url = fixture ? new URL(source, base) : new URL(source);
    if (url.username || url.password || !/\.pdf$/i.test(url.pathname)) return null;
    if (/^https?:$/.test(url.protocol) || (!remoteOnly && url.protocol === 'file:')) return url;
  } catch {
    return null;
  }
  return null;
}

export async function fetchPdfSource(source, useSiteSession = false) {
  const response = await fetch(source, {
    credentials: useSiteSession ? 'include' : 'omit',
    // A signed-in retry is authorized for the displayed site only.
    redirect: useSiteSession ? 'error' : 'follow',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok || /^text\/html\b/i.test(response.headers.get('content-type') || '')) {
    await response.body?.cancel().catch(() => {});
    throw new Error(response.ok ? 'The site returned a web page instead of a PDF.' : `HTTP ${response.status}`);
  }
  return response;
}
