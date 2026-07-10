// PSX TradeMind — Google Sheet CSV proxy
// Node 20 / CommonJS
//
// Fetches a Google Sheet that's been "Published to the web" as CSV and hands
// the raw CSV text back to the browser. This exists purely to dodge CORS:
// Google's published-CSV endpoint does not send an Access-Control-Allow-Origin
// header, so the browser can't fetch it directly from psx-tradem.vercel.app.
// A serverless function has no such restriction — it's just a server making
// an HTTP request — so it fetches on the client's behalf and passes the CSV
// straight through.
//
// Expects: GET /api/sheet?url=<published-csv-url>
// The url must be a Google Sheets "output=csv" export/pub link. We validate
// the host to make sure this endpoint can't be turned into an open proxy for
// arbitrary URLs.

function send(res, status, body, contentType) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'no-store'); // portfolio data — always fetch fresh
  res.setHeader('Content-Type', contentType);
  res.status(status).end(body);
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  try {
    const url = req.query && req.query.url;
    if (!url || typeof url !== 'string') {
      return send(res, 400, JSON.stringify({ error: 'Missing ?url=' }), 'application/json');
    }

    let parsed;
    try { parsed = new URL(url); } catch (e) {
      return send(res, 400, JSON.stringify({ error: 'Invalid URL' }), 'application/json');
    }

    // Only allow Google's own sheet-export hosts — this stops the endpoint
    // being (ab)used as a generic CORS-bypass proxy for any website.
    const ALLOWED_HOSTS = ['docs.google.com', 'spreadsheets.google.com'];
    if (!ALLOWED_HOSTS.includes(parsed.hostname)) {
      return send(res, 400, JSON.stringify({ error: 'URL must be a docs.google.com published-sheet link' }), 'application/json');
    }

    const upstream = await fetch(parsed.toString(), {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PSXTradeMind/1.0)' },
    });

    if (!upstream.ok) {
      return send(res, 502, JSON.stringify({ error: `Sheet fetch failed (${upstream.status}). Make sure it's Published to the web as CSV, not just shared.` }), 'application/json');
    }

    const text = await upstream.text();

    // Google returns an HTML sign-in/redirect page (not CSV) if the sheet
    // isn't actually published — catch that early with a clear error instead
    // of silently trying to parse HTML as CSV rows.
    if (/^\s*<(!DOCTYPE|html)/i.test(text)) {
      return send(res, 502, JSON.stringify({ error: 'That link returned a Google login/HTML page, not CSV. Use File → Share → Publish to web → CSV in Google Sheets, then paste that link here.' }), 'application/json');
    }

    return send(res, 200, text, 'text/csv');
  } catch (e) {
    return send(res, 500, JSON.stringify({ error: e.message || 'Unknown error' }), 'application/json');
  }
};
