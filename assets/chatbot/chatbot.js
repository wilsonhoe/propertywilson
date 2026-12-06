(() => {
  'use strict';
  const mount = () => {
    if (document.getElementById('pw-chat')) return;
    const el = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text) node.textContent = text;
      return node;
    };
    const safeLink = value => {
      try {
        const url = new URL(value, 'https://propertywilson.com');
        return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
      } catch {
        return null;
      }
    };
    const inline = (parent, text) => {
      const tokens = /\[([^\]]+)\]\(([^\s)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\n]+)\*|https?:\/\/[^\s<>]+/g;
      let offset = 0;
      for (const match of text.matchAll(tokens)) {
        if (match.index > offset) parent.append(el('span', '', text.slice(offset, match.index)));
        if (match[1]) {
          const href = safeLink(match[2]);
          const node = el(href ? 'a' : 'span', '', href ? match[1] : match[0]);
          if (href) {
            node.href = href;
            node.target = '_blank';
            node.rel = 'noopener noreferrer';
          }
          parent.append(node);
        } else if (match[3] || match[4] || match[5]) {
          parent.append(el(match[3] ? 'strong' : match[4] ? 'code' : 'em', '', match[3] || match[4] || match[5]));
        } else {
          const value = match[0].replace(/[.,;:!?]+$/, '');
          const link = el('a', '', value);
          link.href = safeLink(value);
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          parent.append(link, el('span', '', match[0].slice(value.length)));
        }
        offset = match.index + match[0].length;
      }
      if (offset < text.length) parent.append(el('span', '', text.slice(offset)));
    };
    const formattedReply = text => {
      const content = el('div', 'pw-chat-content');
      let paragraph = [];
      let list = null;
      const flush = () => {
        if (paragraph.length) {
          const node = el('p');
          inline(node, paragraph.join(' '));
          content.append(node);
          paragraph = [];
        }
      };
      for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
        const heading = line.match(/^\s*#{1,6}\s+(.+)$/);
        const item = line.match(/^\s*(?:([-*+])|([0-9]+)[.)])\s+(.+)$/);
        if (!line.trim() || heading || item) flush();
        if (heading) {
          const node = el('h3');
          inline(node, heading[1]);
          content.append(node);
          list = null;
        } else if (item) {
          const tag = item[2] ? 'ol' : 'ul';
          if (!list || list.tagName.toLowerCase() !== tag) {
            list = el(tag);
            if (item[2]) list.start = Number(item[2]);
            content.append(list);
          }
          const node = el('li');
          inline(node, item[3]);
          list.append(node);
        } else {
          list = null;
          if (line.trim()) paragraph.push(line.trim());
        }
      }
      flush();
      return content;
    };
    const root = el('div', 'pw-chat');
    root.id = 'pw-chat';
    const launcher = el('button', 'pw-chat-launcher', 'Ask about property');
    launcher.type = 'button';
    launcher.setAttribute('aria-expanded', 'false');
    launcher.setAttribute('aria-controls', 'pw-chat-panel');
    const panel = el('section', 'pw-chat-panel');
    panel.id = 'pw-chat-panel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-labelledby', 'pw-chat-title');
    const header = el('header', 'pw-chat-header');
    const heading = el('div');
    const title = el('h2', '', 'Property assistant');
    title.id = 'pw-chat-title';
    heading.append(el('p', 'pw-chat-eyebrow', 'PROPERTY WILSON'), title);
    const close = el('button', 'pw-chat-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close property chat');
    header.append(heading, close);
    const notice = el('p', 'pw-chat-notice', 'AI-generated general information. Confirm current rules with official sources or Wilson. Messages go to Google Gemini; do not share NRIC, contact details or financial documents.');
    notice.id = 'pw-chat-notice';
    panel.setAttribute('aria-describedby', notice.id);
    const status = el('p', 'pw-chat-status', 'Open chat to check availability.');
    status.setAttribute('role', 'status');
    heading.append(status);
    const log = el('div', 'pw-chat-log');
    log.setAttribute('role', 'log');
    log.setAttribute('aria-label', 'Property chat messages');
    log.setAttribute('aria-live', 'polite');
    log.setAttribute('aria-relevant', 'additions');
    log.tabIndex = 0;
    const welcome = el('p', 'pw-chat-welcome', 'Hello. I’m an AI assistant, not Wilson personally. What would you like to understand about Singapore property?');
    log.append(welcome);
    const starters = el('div', 'pw-chat-starters');
    starters.setAttribute('aria-label', 'Suggested questions');
    const form = el('form', 'pw-chat-form');
    const label = el('label', 'pw-chat-label', 'Your property question');
    label.htmlFor = 'pw-chat-input';
    const input = el('textarea', 'pw-chat-input');
    input.id = 'pw-chat-input';
    input.maxLength = 1000;
    input.rows = 1;
    input.placeholder = 'Ask a property question…';
    input.setAttribute('aria-describedby', 'pw-chat-notice pw-chat-counter');
    const actions = el('div', 'pw-chat-actions');
    const counter = el('span', 'pw-chat-counter', '0 / 1000');
    counter.id = 'pw-chat-counter';
    const send = el('button', 'pw-chat-send', 'Send');
    send.setAttribute('aria-label', 'Send question');
    send.type = 'submit';
    send.disabled = true;
    actions.append(send);
    const error = el('p', 'pw-chat-error');
    error.hidden = true;
    error.setAttribute('role', 'alert');
    const retry = el('button', 'pw-chat-retry', 'Check availability');
    retry.type = 'button';
    retry.hidden = true;
    form.append(label, input, actions, counter, error, retry);
    const footer = el('footer', 'pw-chat-footer');
    const handoff = el('a', 'pw-chat-handoff', 'Speak with Wilson on WhatsApp ↗');
    handoff.href = 'https://wa.me/6591448211';
    handoff.target = '_blank';
    handoff.rel = 'noopener noreferrer';
    const sources = el('div', 'pw-chat-sources', 'Official sources: ');
    for (const [name, url] of [['HDB', 'https://www.hdb.gov.sg/'], ['IRAS', 'https://www.iras.gov.sg/'], ['CPF', 'https://www.cpf.gov.sg/']]) {
      const link = el('a', '', name);
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      sources.append(link);
    }
    footer.append(handoff, sources);
    const information = el('details', 'pw-chat-information');
    information.append(el('summary', 'pw-chat-information-toggle', 'AI guidance · Privacy & official sources'));
    const informationBody = el('div', 'pw-chat-information-body');
    informationBody.append(notice, footer);
    information.append(informationBody);
    log.append(starters);
    panel.append(header, information, log, form);
    root.append(panel, launcher);
    document.body.append(root);
    const viewport = globalThis.visualViewport;
    if (viewport) {
      const fitViewport = () => {
        root.style.setProperty('--pw-viewport-height', `${viewport.height}px`);
        root.style.setProperty('--pw-viewport-top', `${viewport.offsetTop}px`);
      };
      viewport.addEventListener('resize', fitViewport);
      viewport.addEventListener('scroll', fitViewport);
      fitViewport();
    }
    let available = false;
    let pending = false;
    let checking = false;
    let remaining = null;
    let history = [];
    let focusBeforeOpen = null;
    const refresh = () => {
      send.disabled = pending || checking || !available || !input.value.trim();
      input.readOnly = pending;
      send.textContent = pending ? 'Sending…' : 'Send';
      retry.disabled = pending || checking;
      for (const button of starters.children) button.disabled = pending;
      counter.textContent = `${input.value.length} / 1000`;
      form.setAttribute('aria-busy', String(pending));
    };
    const request = async (options = {}) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);
      try {
        const response = await fetch('/api/property-chat', { ...options, signal: controller.signal, cache: 'no-store', credentials: 'same-origin' });
        const data = await response.json();
        if (!response.ok) {
          const failure = new Error(typeof data.error === 'string' ? data.error : 'The service could not answer.');
          failure.code = data.code;
          throw failure;
        }
        return data;
      } finally {
        clearTimeout(timer);
      }
    };
    const showError = text => {
      error.textContent = text;
      error.hidden = false;
      retry.hidden = false;
    };
    const check = async () => {
      if (pending || checking) return;
      checking = true;
      available = false;
      error.hidden = true;
      status.textContent = 'Checking the AI connection…';
      refresh();
      try {
        const data = await request();
        if (typeof data.available !== 'boolean' || !Number.isInteger(data.remaining) || data.remaining < 0) throw new Error('Unexpected availability response.');
        remaining = data.remaining;
        available = data.available && remaining > 0;
        status.textContent = remaining === 0 ? 'The 50-reply pilot is fully used. Contact Wilson in Privacy & sources.' : available ? `Google Gemini · ${remaining} pilot replies left` : 'AI is currently unavailable. Contact Wilson in Privacy & sources.';
        retry.hidden = available || remaining === 0;
      } catch {
        status.textContent = 'Connection not confirmed.';
        showError('Could not check the AI service. Check availability to try again, or contact Wilson.');
      } finally {
        checking = false;
        refresh();
      }
    };
    const hide = () => {
      panel.hidden = true;
      launcher.setAttribute('aria-expanded', 'false');
      (focusBeforeOpen?.isConnected ? focusBeforeOpen : launcher).focus();
    };
    launcher.addEventListener('click', () => {
      if (!panel.hidden) return hide();
      focusBeforeOpen = document.activeElement;
      panel.hidden = false;
      launcher.setAttribute('aria-expanded', 'true');
      close.focus();
      check();
    });
    close.addEventListener('click', hide);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !panel.hidden) {
        event.preventDefault();
        hide();
      }
    });
    input.addEventListener('input', refresh);
    retry.addEventListener('click', check);
    for (const [labelText, question] of [['HDB vs condo', 'How should I compare buying an HDB resale flat with a condo?'], ['Selling checklist', 'What should I prepare before selling my Singapore property?'], ['Renting', 'What should I check before renting a home in Singapore?']]) {
      const button = el('button', 'pw-chat-starter', labelText);
      button.type = 'button';
      button.addEventListener('click', () => {
        input.value = question;
        refresh();
        input.focus();
      });
      starters.append(button);
    }
    const addMessage = (role, content) => {
      const bubble = el('div', `pw-chat-message pw-chat-message-${role}`);
      bubble.append(el('p', 'pw-chat-speaker', role === 'user' ? 'You' : 'Property assistant'), role === 'assistant' ? formattedReply(content) : el('p', 'pw-chat-content', content));
      log.append(bubble);
      log.scrollTop = role === 'assistant' ? bubble.offsetTop : log.scrollHeight;
      return bubble;
    };
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const text = input.value.trim();
      if (pending || checking || !available || !text || text.length > 1000) return;
      let messages = [...history, { role: 'user', content: text }].slice(-7).map(message => ({ role: message.role, content: message.content.slice(0, 1600) }));
      while (messages[0]?.role !== 'user' || messages.reduce((sum, message) => sum + message.content.length, 0) > 6000) messages.shift();
      pending = true;
      starters.hidden = true;
      error.hidden = true;
      retry.hidden = true;
      const bubble = addMessage('user', text);
      status.textContent = 'Waiting for Google Gemini…';
      refresh();
      try {
        const data = await request({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }) });
        if (typeof data.reply !== 'string' || !data.reply.trim() || data.source !== 'gemini' || !Number.isInteger(data.remaining) || data.remaining < 0) throw new Error('The AI service returned an unexpected response.');
        history = [...messages, { role: 'assistant', content: data.reply }];
        addMessage('assistant', data.reply);
        input.value = '';
        remaining = data.remaining;
        available = remaining > 0;
        status.textContent = available ? `Google Gemini · ${remaining} pilot replies left` : 'The 50-reply pilot is fully used. Contact Wilson in Privacy & sources.';
      } catch (failure) {
        bubble.append(el('p', 'pw-chat-delivery', 'Reply not received. This question is not included in future conversation context.'));
        status.textContent = 'No AI reply received.';
        showError(failure.name === 'AbortError' ? 'The reply timed out after 25 seconds. Your question may have reached Google. Nothing will be resent automatically.' : 'Could not receive a reply. Your question may have reached Google. Nothing will be resent automatically. Check availability or contact Wilson.');
        available = false;
      } finally {
        pending = false;
        refresh();
      }
    });
    refresh();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
