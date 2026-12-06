import { pathToFileURL } from 'node:url';

const origins = ['https://propertywilson.com', 'https://www.propertywilson.com'];
const pages = ['/', '/tools/', '/bto-vs-resale/', '/hdb-grants/'];
const stylesheet = '<link rel="stylesheet" href="/assets/chatbot/chatbot.css">';
const scriptTag = '<script src="/assets/chatbot/chatbot.js" defer>';
const script = '<script src="/assets/chatbot/chatbot.js" defer></script>';

export async function verifyChatbot({ fetchImpl = fetch } = {}) {
  const checks = [];
  async function get(url) {
    let response;
    try {
      response = await fetchImpl(url, { signal: AbortSignal.timeout(20000), cache: 'no-store' });
    } catch (error) {
      throw new Error(`${url}: ${error.message}`);
    }
    if (response.status !== 200) throw new Error(`${url}: expected HTTP 200, received ${response.status}`);
    return response;
  }
  for (const origin of origins) {
    const apiUrl = `${origin}/api/property-chat`;
    const response = await get(apiUrl);
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error(`${apiUrl}: expected JSON status`);
    const status = await response.json();
    if (status.available !== true || !Number.isInteger(status.remaining) || status.remaining < 0 || status.remaining > 50) throw new Error(`${apiUrl}: chatbot unavailable or invalid budget status`);
    checks.push({ url: apiUrl, remaining: status.remaining });
    for (const path of pages) {
      const url = `${origin}${path}`;
      const page = await get(url);
      if (!page.headers.get('content-type')?.includes('text/html')) throw new Error(`${url}: expected HTML`);
      const html = await page.text();
      const cssTags = html.match(/<link\b[^>]*\bhref=["'][^"']*\/assets\/chatbot\/chatbot\.css(?:\?[^"']*)?["'][^>]*>/gi) || [];
      const jsTags = html.match(/<script\b[^>]*\bsrc=["'][^"']*\/assets\/chatbot\/chatbot\.js(?:\?[^"']*)?["'][^>]*>/gi) || [];
      if (cssTags.length !== 1 || cssTags[0] !== stylesheet || jsTags.length !== 1 || jsTags[0] !== scriptTag) throw new Error(`${url}: expected one canonical chatbot stylesheet and deferred script`);
      if (html.indexOf(stylesheet) > html.indexOf('</head>') || html.indexOf(script) > html.indexOf('</body>') || !html.includes(script)) throw new Error(`${url}: chatbot tags are outside head/body`);
      checks.push({ url, cssTags: cssTags.length, jsTags: jsTags.length });
    }
    for (const path of ['/assets/chatbot/chatbot.css', '/assets/chatbot/chatbot.js']) {
      const url = `${origin}${path}`;
      await get(url);
      checks.push({ url, status: 200 });
    }
  }
  return checks;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const checks = await verifyChatbot();
    console.log(`PASS: ${checks.length} live chatbot checks across both hostnames; no provider attempts consumed.`);
  } catch (error) {
    console.error(`FAIL: ${error.message}`);
    process.exitCode = 1;
  }
}
