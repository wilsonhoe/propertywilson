# PropertyWilson

The Cloudflare Worker in `scripts/chat-worker.mjs` serves static files through the `ASSETS` binding and handles `/api/property-chat` before asset lookup. For every HTML response, it removes existing same-origin chatbot stylesheet/script tags and injects one stylesheet in `<head>` and one deferred script before `</body>`. Keep chatbot tags out of source pages; this also covers new public pages without editing each page.

`config/wrangler.jsonc` binds both `propertywilson.com` and `www.propertywilson.com` to the `propertywilson` Worker as custom domains. `run_worker_first` ensures that HTML injection and the API run before static asset lookup. Widget styles reset the older guides' generic section, header, heading and footer styles without editing their original pages.

On phones and short windows, the chat uses the available visual viewport, with a compact header and fixed composer around a scrolling conversation. Privacy and official sources remain in an expandable section; suggested questions disappear after the first send. Reply headings, numbered/bulleted lists, emphasis, code and HTTP(S) links are built with DOM elements and text nodes. Model text is never inserted as HTML, and executable link schemes remain literal text. A new reply opens at its beginning rather than jumping to the end of a long answer.

Deploy the Worker and its assets together:

```sh
node --test tests/*.test.mjs
npx wrangler dev --config config/wrangler.jsonc
npx wrangler deploy --config config/wrangler.jsonc
node scripts/verify-chatbot.mjs
```

Cloudflare Workers Builds must use `node --test tests/*.test.mjs` as the build command and `npx wrangler deploy --config config/wrangler.jsonc && node scripts/verify-chatbot.mjs` as the deploy command, with repository root `/`. The plain `npx wrangler deploy` command misses the configuration in `config/` and can auto-detect an assets-only site. Keep the explicit configuration on both connected Git triggers. The post-deploy verifier checks both hostnames, all four pages, the two widget assets and API status using GET requests only; it exits nonzero if the chatbot is missing or unavailable without using a Gemini attempt.

Never use a files-only deployment: it replaces the chat API and HTML injection with static assets. Keep `GEMINI_API_KEY` only as a Worker secret, and retain the `CHAT_BUDGET` D1 binding and `ASSETS` binding. Check `npx wrangler secret list --config config/wrangler.jsonc` and the live `/api/property-chat` response after deployment. DNS and D1 schema changes require Wilson's approval.

The D1 pilot budget permits 50 provider attempts across all visitors, including failed provider calls. Test exhaustion against a local database rather than consuming the public allowance. `node --test tests/*.test.mjs` covers the atomic cap and uses real workerd HTML rewriting to check all four source pages, duplicate tags, static assets and API routing.

After deployment, check both hostnames: the chatbot CSS/JS and API status must return 200; send one real question; open the widget on `/`, `/tools/`, `/bto-vs-resale/` and `/hdb-grants/` on desktop and mobile. Confirm that the panel, send button and official-source links fit or can be scrolled into view. Check a successful GA4 collection request and follow the "Home, lah." card through a complete quiz.

For rollback, select a verified full Worker version with the secret and D1 binding, then use `npx wrangler rollback <version-id> --name propertywilson --config config/wrangler.jsonc`. A rollback selects the active version; later uploads inherit bindings from the latest uploaded version. If an assets-only upload removed the secret, Cloudflare's [version binding inheritance API](https://developers.cloudflare.com/api/resources/workers/subresources/beta/subresources/workers/subresources/versions/methods/create/) supports inheriting it from a known version without exposing its value. Verify the latest upload's secret before the next full deployment.
