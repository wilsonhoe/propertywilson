import { handleChat } from './gemini-chat.mjs';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/property-chat') return handleChat(request, env);
    const response = await env.ASSETS.fetch(request);
    if (url.pathname !== '/' || !response.headers.get('content-type')?.includes('text/html')) return response;
    return new HTMLRewriter()
      .on('head', { element(element) { element.append('<link rel="stylesheet" href="/assets/chatbot/chatbot.css">', { html: true }); } })
      .on('body', { element(element) { element.append('<script src="/assets/chatbot/chatbot.js" defer></script>', { html: true }); } })
      .transform(response);
  }
};
