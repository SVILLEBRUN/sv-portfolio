# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Context

Personal portfolio of Sébastien Villebrun, live at https://sebastien-villebrun.com. Hand-built to experiment with technologies (Nuxt 4, Nuxt UI v4, Nuxt Content v3, Tailwind v4, @vueuse/motion) while staying fully functional, contact form included. The design is deliberately personal: follow the existing style rather than "normalizing" it.

## Language conventions

- **Conversations with the user are in French.**
- **All code is written in English**: identifiers, comments, commit messages, log and error messages, docs.
- The only exception is user-facing text, which is localized in French, English and Spanish. It lives in `content/{fr,en,es}/`, not in components.
- Text only the user reads stays in French, e.g. the `De : ` line appended to contact emails in `ContactForm.vue`.

## Git

**Never commit (or push) without asking the user first**, even when a task is finished. Pushing to `master` builds and publishes the production images, without deploying them (see Deployment). When asked to commit, use the `commit` skill (`.claude/skills/commit/`), which holds the message format and splitting rules.

## Commands

Package manager: **pnpm**. Native builds for `better-sqlite3`, `esbuild` and `vue-demi` are allowed in `pnpm-workspace.yaml`; if pnpm blocks a native build, run `pnpm approve-builds`.

```bash
pnpm install          # also runs `nuxt prepare` (postinstall)
pnpm dev              # http://localhost:3000
pnpm build            # Nitro build into .output/
pnpm preview          # preview the production build
pnpm generate         # static build (not used in production)
pnpm test             # the whole suite: builds the app in .test-build/, then runs Vitest and Chromium (about 30 s)
pnpm test:image       # builds the production image under a :test tag and checks that it answers (needs Docker)

docker compose up                                    # containerized dev with HMR (dev.Dockerfile), port 8081 (HMR on 24678)
docker compose -f docker-compose.prod.yml up --build # local production image, port 8081, reads .env
docker build -f Dockerfile.dependencies -t sebvillebrun/sv-portfolio-dependencies:latest .  # needed before the line above if dependencies changed
```

No linter or typecheck is configured in this project.

## Environment variables

Copy `.env.example` to `.env` (ignored by git and Docker): `NUXT_MAIL_USER`, `NUXT_MAIL_PASS` (Gmail app password), `NUXT_MAIL_TARGET` (recipient). Exposed server-side as `runtimeConfig.mailUser/mailPass/mailTarget` in [nuxt.config.ts](nuxt.config.ts). Without them, `/api/contact` returns 500.

## Architecture

**Single-page** site (`app/pages/index.vue`) where **all text comes from Nuxt Content**; there are no i18n message files.

- **Multilingual content**: each of `content/{fr,en,es}/` holds `index.yml`, `header.yml`, `footer.yml`, `seo.yml`, `error.yml` and `about_me.md`. Each file type is a collection typed by a zod schema in [content.config.ts](content.config.ts), with `z` imported from `zod` (v4) and not from `@nuxt/content`, which asks for zod 3: an override in `pnpm-workspace.yaml` gives it zod 4, and the `.editor()` of its own `z` then has no effect. Editor options go through `property(...)`, with `.optional()` after it, as in `property(z.string()).editor({ input: 'icon' }).optional()`: `property(z.string().optional())` can't be converted, and the collection then loses all its fields with only an error in the build logs. The schemas type the fields but don't check the files: a missing or misspelled field breaks neither the build nor the query, it leaves a hole in the page. Only `pnpm test` reports a field that one language lacks. Adding or changing a field means updating the schema **and** all three locales.
- **Content queries**: each component uses `useAsyncData` + `queryCollection(...).path(...)` with `watch: [locale]`, and falls back to the default locale (`fr`) when a translation is missing. Paths are `/${locale}` for `index.yml` and `/${locale}/<name>` for the others (e.g. `/${locale}/seo`). Reuse this pattern for any new collection.
- **Shared types**: `content.config.ts` also exports schemas/types (`ProjectItem`, `ContactForm`) that components import via `@@/content.config`.
- **HTML in content**: some fields (`hero.title`, `contact.title`) contain HTML (e.g. `<span class="text-gradient">`) rendered with `v-html`.
- **i18n**: `@nuxtjs/i18n` with the `prefix_except_default` strategy. Default is `fr` (no prefix), plus `/en` and `/es`; `/fr` and `/fr/**` 301-redirect to `/` through `routeRules` in [nuxt.config.ts](nuxt.config.ts) so the French page has a single URL. The `hreflang` links are hardcoded in [app/app.vue](app/app.vue) and must be updated if a locale is added. The canonical link is generated per route by `nuxt-seo-utils` (part of `@nuxtjs/seo`); do not hardcode it.
- **SEO**: `@nuxtjs/seo`, with the bundled modules we don't use (`ogImage`, `aiReady`, `skewProtection`) disabled in [nuxt.config.ts](nuxt.config.ts). Meta, Open Graph and Schema.org (`definePerson`) tags are filled in `app/app.vue` from the `seo` collection.
- **Images**: `@nuxt/image` with `image.dir = 'assets/images'`. Paths in content (`/frontend.png`, `/tools_logo/vue_js.png`, `/projects/...`) are relative to `app/assets/images/`, not `public/`. Always give each `NuxtImg` its display size (`width`/`height` with `fit="inside"` for logos, `sizes` for large pictures) and `loading="lazy"`, otherwise ipx serves the full-size source. Exception: the tools carousel stays eager because its slide widths come from the loaded images. ipx responses are cached for 30 days (`image.ipx.maxAge`, in browsers and on the Cloudflare edge) and their URLs carry no content hash: an image replaced under the same file name can stay stale for returning visitors for up to 30 days, and a Cloudflare purge only refreshes the edge. Give a replaced image a new file name.
- **Icons**: served from the installed `@iconify-json/lucide` and `@iconify-json/tabler` collections, never from api.iconify.design (`icon.fallbackToApi: false`). An icon from another collection only shows once its `@iconify-json/<collection>` package is installed.
- **Components**: auto-imported with `pathPrefix: false`, so they are referenced by file name only (`<ContactForm>`, not `<UiContactForm>`), whatever their subfolder (`layout/`, `ui/`).
- **Theme**: Nuxt UI colors (`primary: indigo`, `secondary: purple`) and header/footer slots live in [app/app.config.ts](app/app.config.ts). Font, weights and letter spacing are redefined in the `@theme` block of [app/assets/css/main.css](app/assets/css/main.css); the Tailwind font weights are shifted from their defaults. The font (Plus Jakarta Sans) is self-hosted at build time by `@nuxt/fonts` through the `fonts` key of [nuxt.config.ts](nuxt.config.ts): do not bring back a Google Fonts `@import`. The hero entrance animation (`animate-slide-up`) is pure CSS in [app/assets/css/animations.css](app/assets/css/animations.css), so the hero stays visible in the server-rendered HTML; `@vueuse/motion` is now only used by `AnimatedTooltip.vue`.
- **Copy animation**: `EmailButton.vue` plays a dotLottie animation from `app/assets/animations/` with a player engine (WASM) served by the site, never from a CDN. `@lottiefiles/dotlottie-web` is only a direct dependency to import that WASM file: keep it on the exact version required by `@lottiefiles/dotlottie-vue`.
- **Anti-bot**: the email address and social links are deliberately wrapped in `<ClientOnly>` so they don't appear in server-rendered HTML. Keep it that way.

### Contact form

`ContactForm.vue` (zod validation, error messages taken from content) → `useMail()` composable → `POST /api/contact` ([server/api/contact.post.ts](server/api/contact.post.ts)) → Nodemailer with the `gmail` service. The expected body is `{ from, replyTo, subject, text }`, where `from` is only the sender's display name (the server pairs it with `replyTo` as an address object, because Nodemailer 11 refuses a string whose name contains an `@`, a quote or a parenthesis), validated on the server by a zod schema: plain strings only, with maximum lengths, because Nodemailer would read objects as file paths, URLs or raw messages. Never pass it an unvalidated value. The endpoint also refuses bodies over 100 kB and limits sending: 5 messages per hour and per visitor (an IPv6 visitor is identified by its /64 network), 30 per hour and 100 per day in total, not counting failed sends in the totals ([server/utils/contactRateLimit.ts](server/utils/contactRateLimit.ts), in memory). After a failed send, the form saves a draft in `sessionStorage` (`contact_form_draft`) and offers to restore it if the page is reloaded. The draft is deleted after a successful send, when it is dismissed, or with the tab. The server only logs a hash of the sender's email.

`better-sqlite3` is only used as Nuxt Content's local database (`.data/`).

### Server protections

Two middlewares in `server/middleware/` protect the routes that modules expose publicly:

- [limitBody.ts](server/middleware/limitBody.ts) refuses (413) any body over 1 kB, or without a declared length, except on `/api/contact`, which has its own limit. A new endpoint that needs a larger body must be exempted there.
- [restrictImages.ts](server/middleware/restrictImages.ts) refuses (400) the `/_ipx` modifiers our pages don't use. A `NuxtImg` with a new format, `fit` or other modifier needs it added there, otherwise the image doesn't load.

Both answer in plain text on purpose: the internal requests of the error page carry the visitor's headers and would be refused too. The security headers are set for every route in `routeRules`. The full Content Security Policy is only in report mode: a new external script, image or API must be added to it. It doesn't allow `eval`, hence `z.config({ jitless: true })` in `ContactForm.vue`. The Nitro cache is capped in [nuxt.config.ts](nuxt.config.ts) (`nitro.storage.cache`).

## Tests

Every change of behaviour ships with its tests, in the same commit.

- **New feature**: test the normal case, the edge cases and, if the route is protected, who must be refused.
- **Fixed bug**: first write a test that fails because of the bug, then fix it. If a known failure (`test.fails`) covers it, remove its mark.
- **Behaviour changed on purpose**: adapt the tests concerned and say so in your summary. Never weaken or delete a test just to make it pass.
- **No test needed**: text, style, documentation, or a refactoring that is already covered.

Before saying that the work is done, run `pnpm test` and give the result. Also run `pnpm test:image` after a change to the Dockerfiles or the dependencies.

How the suite works:

- `test/*.test.ts` run against the real production server, in its own process ([test/support/server.ts](test/support/server.ts)). The app is rebuilt on every run, without `.env` and without touching `.nuxt`, so `pnpm dev` can stay open. Chromium must be installed once: `pnpm exec playwright install --only-shell chromium`.
- **Nothing leaves the machine**: a connection to another host is refused and fails the test, even when the app swallows the error ([test/support/network-guard.ts](test/support/network-guard.ts)). Only the build downloads the font files. Gmail is played by a local SMTP server ([test/support/gmail.ts](test/support/gmail.ts)).
- The clock of the server is frozen: move it with `server.advanceClock()`, never wait. The contact counters live in memory, so `contact.test.ts` starts a new server for each test.
- Use `server.request()` rather than `fetch`, which follows redirects and rewrites `..` in paths.
- The texts change often: check the structure, the language or the difference between two languages, never a sentence.
- The repository and its CI logs are public: no test, comment or commit message may describe a flaw that is not fixed yet.

## Deployment

A push to `master` triggers [.github/workflows/docker-image.yml](.github/workflows/docker-image.yml) on a **self-hosted** runner. Never add a `pull_request` trigger to it. It builds two `linux/arm64` images and pushes them to Docker Hub:

- `sebvillebrun/sv-portfolio-dependencies:latest` ([Dockerfile.dependencies](Dockerfile.dependencies)), the installed `node_modules`. A `dorny/paths-filter` step only rebuilds it when `Dockerfile.dependencies`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` or `.npmrc` change. Keep that list in sync with the files the Dockerfile copies. Actions are pinned to a commit SHA, with the version in a comment; Dependabot updates them, and the npm packages, once a month.
- `sebvillebrun/sv-portfolio:latest`, the `production-stage` target of the [Dockerfile](Dockerfile), which starts `FROM` the dependencies image. Its build stage fails if the manifests differ from the ones baked into the dependencies image, rather than shipping stale `node_modules`.

The builder (`raspberrypi`) stays on the Raspberry Pi with its cache and is shared by all the apps there. The cached system packages are only updated by the monthly run of the workflow, which builds without cache.

Local dev (`docker-compose.yml`) uses the standalone [dev.Dockerfile](dev.Dockerfile), which installs dependencies itself. The final image only contains `.output/` and runs `node server/index.mjs` on port 8081 as the unprivileged `node` user, which owns `/app` because Nuxt Content writes its SQLite database there. The mail variables must be passed to the container one by one (`environment` in `docker-compose.prod.yml`), never with `env_file`, so that it only gets what it needs. **Pushing to `master` means publishing to production.**
