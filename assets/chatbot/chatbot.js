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
    const title = el('h2', '', 'Property questions, made clearer');
    title.id = 'pw-chat-title';
    heading.append(el('p', 'pw-chat-eyebrow', 'PROPERTY WILSON · AI ASSISTANT'), title);
    const close = el('button', 'pw-chat-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close property chat');
    header.append(heading, close);
    const notice = el('p', 'pw-chat-notice', 'AI-generated general information. Confirm current rules with official sources or Wilson. Messages go to Google Gemini; do not share NRIC, contact details or financial documents.');
    notice.id = 'pw-chat-notice';
    panel.setAttribute('aria-describedby', notice.id);
    const status = el('p', 'pw-chat-status', 'Open chat to check availability.');
    status.setAttribute('role', 'status');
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
    input.rows = 2;
    input.placeholder = 'For example: HDB resale or condo?';
    input.setAttribute('aria-describedby', 'pw-chat-notice pw-chat-counter');
    const actions = el('div', 'pw-chat-actions');
    const counter = el('span', 'pw-chat-counter', '0 / 1000');
    counter.id = 'pw-chat-counter';
    const send = el('button', 'pw-chat-send', 'Send question');
    send.type = 'submit';
    send.disabled = true;
    actions.append(counter, send);
    const error = el('p', 'pw-chat-error');
    error.hidden = true;
    error.setAttribute('role', 'alert');
    const retry = el('button', 'pw-chat-retry', 'Check availability');
    retry.type = 'button';
    retry.hidden = true;
    form.append(label, input, actions, error, retry);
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
    panel.append(header, notice, status, log, starters, form, footer);
    root.append(panel, launcher);
    document.body.append(root);
    let available = false;
    let pending = false;
    let checking = false;
    let remaining = null;
    let history = [];
    let focusBeforeOpen = null;
    const refresh = () => {
      send.disabled = pending || checking || !available || !input.value.trim();
      input.readOnly = pending;
      send.textContent = pending ? 'Waiting for reply…' : 'Send question';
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
        status.textContent = remaining === 0 ? 'The 50-reply pilot is fully used. Please contact Wilson below.' : available ? `AI available · ${remaining} pilot replies left across all visitors.` : 'AI is currently unavailable. You can contact Wilson below.';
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
      bubble.append(el('p', 'pw-chat-speaker', role === 'user' ? 'You' : 'AI assistant'), el('p', 'pw-chat-content', content));
      log.append(bubble);
      log.scrollTop = log.scrollHeight;
      return bubble;
    };
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const text = input.value.trim();
      if (pending || checking || !available || !text || text.length > 1000) return;
      let messages = [...history, { role: 'user', content: text }].slice(-7).map(message => ({ role: message.role, content: message.content.slice(0, 1600) }));
      while (messages[0]?.role !== 'user' || messages.reduce((sum, message) => sum + message.content.length, 0) > 6000) messages.shift();
      pending = true;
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
        status.textContent = available ? `Reply from Google Gemini · ${remaining} pilot replies left across all visitors.` : 'The 50-reply pilot is fully used. Please contact Wilson below.';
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
