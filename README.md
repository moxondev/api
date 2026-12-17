# @moxon/api

## About

`@moxon/api` bundles 50+ self-contained endpoints, each usable as a function or over HTTP: encryption, matrix math, SVG charts, CSV, JWT, TOTP, barcodes, fake data generation, text processing, validation and more. Install it and import — no configuration, no setup step, types included.

It works two ways:

- **As a library** — import any module directly into your code.
- **As a server** — a single import boots an Express app that exposes every module over HTTP.

The HTTP surface is versioned from `v4` to `v6`, and every version stays mounted side by side, so a new release never changes the behaviour of the one you already target. The full endpoint reference lives on [moxon.dev](https://moxon.dev).

## Migrating from `@20syldev/api`

`@moxon/api` is the new name of `@20syldev/api`, which no longer receives updates. The `6.1.0-pre` pre-release (tagged `6.1.0-pre` on GitHub, published to npm as `6.0.0-pre`) carries the code of `@20syldev/api@6.0.0` under the new name, and every release since ships only as `@moxon/api`. The exports and the `/v6` HTTP API are unchanged, so migrating only takes a rename.

```bash
npm uninstall @20syldev/api
npm install @moxon/api
```

Then replace the package name in your imports. The subpaths are the same.

```diff
- import { evaluate } from '@20syldev/api/v6';
+ import { evaluate } from '@moxon/api/v6';
```

## Requirements

**Node.js >= 22.12.0.** The package ships as ESM, but that does not lock out CommonJS: Node has been able to `require()` an ESM module since 22.12, which is why that is the floor. The library entry works from both module systems.

```js
import { evaluate } from '@moxon/api'; // ESM
const { evaluate } = require('@moxon/api'); // CommonJS
```

The server entry loads its plugins asynchronously, so it must be imported rather than required:

```js
await import('@moxon/api/server'); // from CommonJS
```

## Installation

```console
$ npm install @moxon/api
```

## Quick start

The root import always resolves to the latest version. Use a subpath (`/v4` to `/v6`) to pin a specific one.

```js
// Latest version, equivalent to '@moxon/api/v6'
import { color, evaluate, username } from '@moxon/api';

// Or a specific version
import { color as colorV4 } from '@moxon/api/v4';

// Evaluate a math expression
const expr = evaluate('sin(pi / 2) + sqrt(4)', 5);
console.log(expr.result); // 3
console.log(expr.expression); // 'sin(pi / 2) + sqrt(4)'

// Generate a random color, converted to every common notation
const c = color();
console.log(c.hex, c.rgb, c.hsl, c.hsv, c.hwb, c.cmyk);

// Generate a random username
const user = username();
console.log(user.username);
```

## What's inside

| Domain             | Exports                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------ |
| **Crypto**         | `asymmetric` `asymmetricAsync` `symmetric` `hash` `jwt` `otp` `token` `password` `captcha` |
| **Math & data**    | **`matrix`** **`algorithms`** `evaluate` `statistics` `convert` `csv`                      |
| **Text**           | **`text`** **`encode`** **`validate`** `caseConvert` `levenshtein` `regex` `parseUrl`      |
| **Graphics**       | **`chart`** `badge` `barcode` `qrcode` `avatar` `placeholder` `color` `palette` `contrast` |
| **Fake data**      | `personal` `address` `plate` `credit` `username` `dice` `domain` `agent`                   |
| **Network & time** | `ip` `geo` `time` `cron` `hyperplanning`                                                   |
| **Stateful**       | `chat` `tic_tac_toe`                                                                       |

The six names in **bold** are namespaces — they group related functions, called as `namespace.method()`:

| Namespace        | Functions                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **`algorithms`** | `factorial` `fibonacci` `gcd` `isprime` `primefactors` `primelist` `roman` `anagram` `palindrome` `reverse` `bubblesort` |
| **`chart`**      | `bar` `line` `pie` `donut`                                                                                               |
| **`encode`**     | `base64encode` `base64decode` `urlencode` `urldecode` `binary` `unbinary` `morse` `unmorse` `caesar` `rot13`             |
| **`matrix`**     | `add` `subtract` `multiply` `scalar` `transpose` `determinant` `inverse` `identity`                                      |
| **`text`**       | `lorem` `slug` `stats` `number`                                                                                          |
| **`validate`**   | `email` `iban` `luhn`                                                                                                    |

Everything else is a plain function, called directly.

Two names differ from their HTTP endpoint, because `case` is a reserved word and `url` is a global identifier:

| Endpoint | Import        |
| -------- | ------------- |
| `/case`  | `caseConvert` |
| `/url`   | `parseUrl`    |

> _`personal` generates **fake** profiles (names, emails, jobs, addresses) for seeding and testing — it holds no real data. `plate` draws licence plates in two modes: `fake` (the default) breaks a rule the registration authority never relaxes, so no vehicle can carry it, while `probable` follows every rule and may match a real vehicle, so never use it to make a plate or to identify anyone._

## Examples

```js
import {
    asymmetric,
    asymmetricAsync,
    caseConvert,
    chart,
    csv,
    evaluate,
    jwt,
    matrix,
    otp,
    parseUrl,
    symmetric,
    validate,
} from '@moxon/api/v5';

// RSA key generation, encryption and decryption
const { publicKey, privateKey } = asymmetric('keygen', {});
const { result: encrypted } = asymmetric('encrypt', { text: 'secret message', publicKey });
const { result: decrypted } = asymmetric('decrypt', { text: encrypted, privateKey });
console.log(decrypted); // 'secret message'

// Same result, but the key pair is generated off the main thread
const keys = await asymmetricAsync('keygen', { modulusLength: 4096 });
console.log(keys.modulusLength); // 4096

// AES-256-GCM symmetric encryption, key derived with scrypt
const { result: blob } = symmetric('encrypt', 'secret message', 'a-strong-key');
const { result: plain } = symmetric('decrypt', blob, 'a-strong-key');
console.log(plain); // 'secret message'

// TOTP secret, code generation and verification
const { secret, uri } = otp('secret', { label: 'alice', issuer: 'MyApp' });
const { code } = otp('generate', { secret });
const { valid } = otp('verify', { secret, code });
console.log(valid); // true

// Decode a JWT without verifying its signature (inspection only)
const { header, payload } = jwt('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.qfhpVR4l');
console.log(header.alg, payload.sub); // 'HS256' '1234567890'

// Evaluate a math expression, with a precision
const { result } = evaluate('log2(8) * (3 + pi)', 4);
console.log(result); // 18.4248

// Matrix product
const { result: product } = matrix.multiply(
    [
        [1, 2],
        [3, 4],
    ],
    [
        [5, 6],
        [7, 8],
    ],
);
console.log(product); // [[19, 22], [43, 50]]

// Render an SVG chart in memory
const { body: svg } = chart.bar(
    { labels: ['Jan', 'Feb', 'Mar'], datasets: [{ label: 'Sales', values: [120, 85, 200] }] },
    { width: 600, height: 300 },
);
// body holds a ready-to-serve SVG string

// Parse CSV into rows, or format rows back into CSV
const { rows } = csv('parse', { csv: 'name,age\nAlice,30\nBob,25' });
console.log(rows); // [{ name: 'Alice', age: '30' }, { name: 'Bob', age: '25' }]

// Convert between case styles
console.log(caseConvert('hello world', 'pascal').result); // 'HelloWorld'

// Split a URL into its components
const parsed = parseUrl('https://example.com/a/b?tag=x&tag=y#top');
console.log(parsed.host, parsed.port, parsed.params, parsed.fragment);

// Validate an email, an IBAN or a card number
console.log(validate.email('alice@example.com').valid); // true
```

## Endpoint manifest

`@moxon/api/manifest` describes the HTTP endpoints as data, for tools that document or call the API. Each entry is typed as `ManifestEntry`: its `name`, `method`, `path` and `category`, the first (`since`) and last (`until`) version that serve it when they are bounded, its `params` and a request example.

```js
import { manifest } from '@moxon/api/manifest';

const hash = manifest.find((entry) => entry.name === 'hash');
console.log(hash.method, hash.path); // 'post' '/hash'
console.log(Object.keys(hash.params)); // ['text', 'method', 'encoding']
console.log(hash.params.encoding); // { type: 'string', options: ['hex', 'base64'], default: 'hex' }
console.log(hash.example); // { text: 'hello', method: 'sha256' }
```

A parameter lists its `type`, its fixed `options` and its `default`. It is marked `required` only when a request without it is refused before the endpoint runs; the other checks stay with the endpoint, so a parameter that is not marked can still be mandatory.

> _The manifest is experimental, and its shape may still change in a minor release. It lists the 43 endpoints that answer plain JSON and keep no state, as 44 entries because `levenshtein` is a GET until `v5` and a POST from `v6`. The endpoints that answer an image, keep a state (chat, tic-tac-toe, the verification of captcha and proof of work) or describe the API itself are not declared yet._

## Running the server

From the installed package, one import mounts every version:

```js
import '@moxon/api/server';
```

From a clone of the repository:

```console
$ npm run build && npm start
```

```console
> @moxon/api@6.6.0 build
> npm run clean && tsc

> @moxon/api@6.6.0 clean
> node -e "require('node:fs').rmSync('dist', { recursive: true, force: true })"

> @moxon/api@6.6.0 start
> node dist/app.js

API is running on
    - http://127.0.0.1:3000
    - http://localhost:3000
```

For development with automatic reloading:

```console
$ npm run dev
```

Endpoints follow the `/:version/:endpoint` pattern — `GET /v5/color`, `GET /v5/evaluate?expr=2%2B2`, `POST /v5/matrix`. `GET /` lists the available versions, and `GET /:version` lists that version's endpoints with their paths.

### Configuration

Every setting is optional and read from the environment; a `.env` file at the project root is loaded automatically. The server runs with none of them set.

| Variable           | Default | Purpose                                                                                                                                                |
| ------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PORT`             | `3000`  | Port the server listens on                                                                                                                             |
| `DOCS_URL`         | —       | Documentation base URL reported by `/`, `/:version` and `/:version/infos`                                                                              |
| `REPO_URL`         | —       | Source repository reported by `/:version/infos`                                                                                                        |
| `INSTANCE_CREATED` | —       | Launch date reported by `/:version/infos`                                                                                                              |
| `LOGS_TOKEN`       | —       | Value required in the `X-Logs-Token` header to read `/logs`; the route answers 404 while unset                                                         |
| `CHALLENGE_SECRET` | random  | Key signing the captcha and proof-of-work tokens; a random one is generated at startup while unset                                                     |
| `TRUSTED_PROXIES`  | one hop | CIDR blocks or `loopback` / `linklocal` / `uniquelocal`, space or comma separated; unset, exactly one reverse proxy is assumed and a warning is logged |
| `GLOBAL_LIMIT`     | `50000` | Requests per hour accepted across the whole instance                                                                                                   |
| `DEFAULT_LIMIT`    | `2000`  | Per-client requests per hour                                                                                                                           |
| `DEFAULT_BURST`    | `50`    | Per-client requests per 10-second window                                                                                                               |

The three metadata variables are omitted from responses when unset, so an instance never advertises somebody else's documentation or repository.

Higher quotas can be granted per client: `ADVANCED_`, `PRO_` and `BUSINESS_` variants of `_LIMIT` and `_BURST` define the tiers, and the matching `*_TOKEN_LIST` variables hold the space-separated bearer tokens that map to them. A client's tier and quota are reported by `GET /auth`. Every burst must be an integer of 1 or more and every limit an integer from 1 to 2^51 - 1, otherwise the instance stops at startup and names the variable.

> _Rate-limit counters live in process memory, so each instance of a multi-instance deployment counts separately. Clients are counted by address: an IPv4-mapped IPv6 address counts as its IPv4 form and any other IPv6 address as its `/64` block, while all the `/64` blocks of one `/48` network share four times the per-client hourly quota. A forwarded address that is not an IP address counts as the connecting peer. Only requests the per-client limits let through use the `GLOBAL_LIMIT` budget. The counters come from [`@moxon/limiter`](https://github.com/moxondev/limiter)._

> _The one-hop default reads the client address from the last `X-Forwarded-For` entry, which is right behind a single reverse proxy such as nginx or Caddy. Exposed directly, callers can forge that header and pick their own address; behind several hops, every caller is counted as the nearest proxy. Set `TRUSTED_PROXIES` to match the actual chain._

> _Captcha and proof-of-work tokens are signed with `CHALLENGE_SECRET`. While it is unset each process invents its own key, so tokens stop verifying after a restart and are rejected by sibling instances — set it explicitly for any deployment running more than one process, with a full-entropy value such as `openssl rand -hex 32`._

### Docker

A public image is published to the GitHub Container Registry for `linux/amd64` and `linux/arm64`. It listens on port `3000` and is configured with the variables above.

```console
$ docker run -d --name moxon -p 3000:3000 ghcr.io/moxondev/api:latest
```

| Tag                 | What it points to                                  |
| ------------------- | -------------------------------------------------- |
| `6.6.0`, `6.6`, `6` | A release, down to the minor and the major version |
| `latest`            | The most recent stable release                     |

Variables go in with `-e`, or in a file with `--env-file`. The image runs as the unprivileged `node` user and writes nothing to disk, so it also starts with a read-only filesystem:

```console
$ docker run -d --name moxon -p 3000:3000 --read-only --tmpfs /tmp \
    --env-file moxon.env ghcr.io/moxondev/api:latest
```

```console
$ cat moxon.env
CHALLENGE_SECRET=<openssl rand -hex 32>
TRUSTED_PROXIES=uniquelocal
```

The image checks itself: `docker ps` reports it `healthy` once `GET /` answers. To build it from a clone, run `docker build -t moxon-api .`.

> _Behind Docker, the client address seen by the server is the one of the reverse proxy or of the Docker network, not the caller's. Set `TRUSTED_PROXIES` to the proxy so that rate limits count real clients._

## Versioning

| Version | What it changes                                                                                                                                                                                                |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `v4`    | The first fully typed version, and the one that introduced the PATCH and DELETE routes                                                                                                                         |
| `v5`    | Adds `base`, `case`, `csv`, `diff`, `evaluate`, `pow`, `read`, `semver`, `url`, `uuid`, asymmetric and symmetric crypto, charts, JWT, matrices and OTP                                                         |
| `v6`    | Adds `badge`, `contrast` and `plate`, the captcha answers with a signed token by default, `levenshtein` moves to POST, chat and tic-tac-toe carry their identifiers in the body, `hyperplanning` is deprecated |

Every version is fully typed. The package root always tracks the latest one.

> _`v1`, `v2` and `v3` were removed in `6.0.0`, along with the untyped JavaScript they shared. Install `@20syldev/api@5.9.0` if you still need them._

> _`hyperplanning` is deprecated: it still works on every version, but `v6` no longer lists it among its endpoints, and it will be removed entirely in `7.0.0`._

## Scripts

| Command          | Description                                             |
| ---------------- | ------------------------------------------------------- |
| `npm run dev`    | Development server with automatic reloading (tsx watch) |
| `npm run build`  | Compile TypeScript to `dist/`                           |
| `npm start`      | Start the production server (`node dist/app.js`)        |
| `npm test`       | Run unit and integration tests                          |
| `npm run format` | Format with Prettier and auto-fix with ESLint           |
| `npm run check`  | TypeScript and ESLint verification                      |

## Documentation

The complete endpoint reference, request examples and usage guides live on [moxon.dev](https://moxon.dev).

## License

BSD 3-Clause. See [LICENSE](LICENSE).
