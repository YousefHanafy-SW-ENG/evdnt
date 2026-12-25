import type { SecretKind } from './index';

interface Pattern {
  kind: SecretKind;
  /** Matches only the part to replace; anything around it goes in a lookbehind or lookahead. */
  regex: RegExp;
}

const API_KEYS = [
  /sk-(?:ant|proj|svcacct|admin|or-v1|lf)-[\w-]{20,}/, // Anthropic, OpenAI, OpenRouter, Langfuse
  /sk-[A-Za-z0-9]{20,}/, // OpenAI (old), DeepSeek
  /[srp]k_(?:live|test)_[A-Za-z0-9]{10,}/, // Stripe, Clerk
  /whsec_[A-Za-z0-9+/=]{20,}/,
  /A(?:KIA|SIA)[A-Z0-9]{16}(?![A-Za-z0-9])/, // AWS
  /AIza[\w-]{35}/, // Google
  /AQ\.[\w-]{30,}/,
  /GOCSPX-[\w-]{20,}/,
  /ya29\.[\w-]{20,}/,
  /gh[pousr]_\w{30,}(?:\.[\w-]+)*/, // GitHub
  /github_pat_\w{40,}/,
  /gl(?:pat|dt|rt|cbt|ptt|ft|soat|agent|oas|imt)-[\w-]{20,}(?:\.\w+)*/, // GitLab
  /xox[abeoprs]-[\w-]{10,}/, // Slack
  /xapp-[\w-]{20,}/,
  /(?<=hooks\.slack\.com\/(?:services|workflows|triggers)\/)[\w/-]{20,}/,
  /(?<=discord(?:app)?\.com\/api\/webhooks\/)\d+\/[\w-]{30,}/,
  /\d{8,10}:AA[\w-]{33}/, // Telegram
  /npm_[A-Za-z0-9]{36}/,
  /pypi-[\w-]{50,}/,
  /SG\.[\w-]{16,}\.[\w-]{16,}/, // SendGrid
  /key-[0-9a-f]{32}(?![0-9a-f])/, // Mailgun
  /SK[0-9a-f]{32}(?![0-9a-f])/, // Twilio
  /re_[A-Za-z0-9]{8}_[A-Za-z0-9]{20,}/, // Resend
  /hf_[A-Za-z0-9]{30,}/, // Hugging Face
  /gsk_[A-Za-z0-9]{30,}/, // Groq
  /xai-[A-Za-z0-9]{30,}/,
  /pplx-[A-Za-z0-9]{30,}/, // Perplexity
  /r8_[A-Za-z0-9]{30,}/, // Replicate
  /tvly-[\w-]{20,}/, // Tavily
  /do[opr]_v1_[0-9a-f]{64}/, // DigitalOcean
  /shp(?:at|ca|pa|ss)_[0-9a-fA-F]{32}/, // Shopify
  /sb_(?:secret|publishable)_[\w-]{20,}/, // Supabase
  /sbp_[0-9a-f]{40}/,
  /lin_api_[A-Za-z0-9]{30,}/, // Linear
  /ntn_[A-Za-z0-9]{40,}/, // Notion
  /secret_[A-Za-z0-9]{40,}/,
  /pat[A-Za-z0-9]{14}\.[0-9a-f]{64}/, // Airtable
  /fig[du]_[\w-]{30,}/, // Figma
  /PMAK-[0-9a-f]{24}-[0-9a-f]{34}/, // Postman
  /dp\.(?:pt|st|ct|sa)\.[\w.-]{40,}/, // Doppler
  /sntry[su]_[\w+/=-]{30,}/, // Sentry
  /ATATT3[\w=-]{30,}/, // Atlassian
  /AGE-SECRET-KEY-1[A-Z0-9]{50,}/,
];

/** `-----BEGIN ... PRIVATE KEY-----` to its end, or as much of the body as is left of a cut-off key. */
const PRIVATE_KEY = (() => {
  const name = String.raw`(?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----`;
  const gap = String.raw`(?:\s|\\+[nr])+`;
  const whole = String.raw`(?:(?!-----BEGIN)[\s\S]){0,20000}?-----END ${name}`;
  const cutOff = String.raw`(?:${gap}[A-Za-z0-9+/=]{16,})+(?:${gap}[A-Za-z0-9+/=]+(?=…))?`;
  return new RegExp(`-----BEGIN ${name}(?:${whole}|${cutOff})`, 'g');
})();

/** Values that only point at a secret: `${PASS}`, `<password>`, `{{ token }}`, or an earlier label. */
const NOT_A_VARIABLE = String.raw`(?!\$[A-Za-z_{(]|[<{]|\[redacted)`;

const secrets: Pattern[] = [
  { kind: 'private key', regex: PRIVATE_KEY },
  // scheme://user:password@host. The first lookahead keeps ports: http://localhost:3000/@scope.
  {
    kind: 'password',
    regex: new RegExp(
      String.raw`(?<=\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:@/?#'"]{0,200}:)(?!\d{1,5}[/?#])${NOT_A_VARIABLE}` +
        String.raw`(?:[^\s/'"\x60<>]+(?=@)|[^\s'"\x60<>]+?(?=@))`,
      'gi',
    ),
  },
  { kind: 'jwt', regex: /(?<![A-Za-z0-9])eyJ[\w-]{8,}(?:\.[\w-]*){1,4}/g },
  {
    kind: 'api key',
    regex: new RegExp(`(?<![A-Za-z0-9])(?:${API_KEYS.map((r) => r.source).join('|')})`, 'g'),
  },
  // A token used as the user name: https://token@host.
  { kind: 'password', regex: /(?<=\bhttps?:\/\/)[\w-]{20,}(?=@)/gi },
  {
    kind: 'password',
    regex: new RegExp(
      String.raw`(?<=\bcurl\b[^\n]{0,400}\s(?:-u|--user)[ =]?['"]?[^\s:'"]{1,100}:)${NOT_A_VARIABLE}[^\s'"]+`,
      'g',
    ),
  },
  { kind: 'password', regex: /(?<=\bAuthorization["']?\s*[:=]\s*["'`]?Basic\s+)[\w+/=-]{8,}/gi },
  { kind: 'bearer token', regex: /(?<=\bAuthorization["']?\s*[:=]\s*["'`]?(?:Bearer|Token)\s+)[\w.~+/=-]{8,}/gi },
  // Without the header name, ask for a digit so that "bearer authentication" stays.
  { kind: 'bearer token', regex: /(?<=\bBearer\s+)(?=[\w.~+/=-]*\d)[\w.~+/-]{16,}=*/gi },
];

const personal: Pattern[] = [
  // Not emails: git@host, package@1.2.3-beta.x and image@2x.png.
  {
    kind: 'email',
    regex:
      /(?<![\w.%+-])(?!git@)[\w.%+-]+(?:@|%40)(?!v?\d+\.\d|\dx\.)(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,24}(?![A-Za-z0-9])/g,
  },
  // Written after a name: phone: 1012345678, wa.me/201012345678.
  {
    kind: 'phone',
    regex:
      /(?<=(?:\b(?:phone|mobile|tel|telephone|whatsapp)(?:[ _-]?(?:number|no))?["']?\s*[:=]\s*["']?|\bwa\.me\/))(?!\+?\d{4}-\d\d-\d\d)\+?\(?\d(?:[ ().-]{0,2}\d){8,14}(?![\w-]|\.\d)/gi,
  },
  // +20 101 234 5678. A diff line that adds a date, +2026-12-25, is not a phone number.
  {
    kind: 'phone',
    regex:
      /(?<![\w.+/-])\+(?!\d{4}-\d\d-\d\d)[1-9](?:[ .-]?\(?\d\)?){8,14}(?![\w-]|\.\d)/g,
  },
  // 01012345678, 010 1234 5678, 07700 900123
  {
    kind: 'phone',
    regex:
      /(?<![\w.+/-])0(?:[1-9]\d{8,9}|\d{1,4}[ -]\d{3,4}[ -]\d{3,4}|\d{4}[ -]\d{6})(?![\w-]|\.\w)/g,
  },
  // 555-123-4567, (555) 123-4567, 1-555-123-4567
  {
    kind: 'phone',
    regex:
      /(?<![\w.+/-])(?:1[ .-])?(?:\([2-9]\d\d\) ?\d{3}[ .-]|[2-9]\d\d([.-])\d{3}\1)\d{4}(?![\w-]|\.\w)/g,
  },
];

export const PATTERNS = { secrets, personal };
