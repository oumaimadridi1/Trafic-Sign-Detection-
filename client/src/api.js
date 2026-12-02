// Calls the server and returns the JSON answer. Errors become normal JavaScript errors.
export async function api(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) {
    let text = await res.text();
    try { text = JSON.parse(text).detail || text; } catch { /* not JSON, keep the text */ }
    throw new Error(text || res.status);
  }
  return res.json();
}

// Same, but sends an object as JSON
export const post = (url, body) =>
  api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
