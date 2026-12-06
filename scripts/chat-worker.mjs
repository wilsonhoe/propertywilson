import { handleChat } from './gemini-chat.mjs';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/property-chat') return handleChat(request, env);
    const response = await env.ASSETS.fetch(request);
    if (!response.headers.get('content-type')?.includes('text/html')) return response;
    return new HTMLRewriter()
      .on('link[href], script[src]', {
        element(element) {
          const attribute = element.tagName === 'link' ? 'href' : 'src';
          const value = element.getAttribute(attribute);
          if (!URL.canParse(value, url)) return;
          const asset = new URL(value, url);
          const path = element.tagName === 'link' ? '/assets/chatbot/chatbot.css' : '/assets/chatbot/chatbot.js';
          if (asset.origin === url.origin && asset.pathname === path) element.remove();
        }
      })
      .on('head', { element(element) { element.append('<link rel="stylesheet" href="/assets/chatbot/chatbot.css">', { html: true }); } })
      .on('body', { element(element) { element.append('<script src="/assets/chatbot/chatbot.js" defer></script>', { html: true }); } })
      .transform(response);
  }
};
