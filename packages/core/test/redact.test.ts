import { describe, expect, test } from 'vitest';
import { redact, type SecretKind } from '../src/index';

// Every secret here is invented and joined at run time, so no scanner finds one in this file.
const alnum = (n: number) => 'a1B2c3D4e5F6g7H8'.repeat(8).slice(0, n);
const hex = (n: number) => '0f1e2d3c4b5a6978'.repeat(8).slice(0, n);
const upper = (n: number) => 'A1B2C3D4E5F6G7H8'.repeat(8).slice(0, n);
const join = (...parts: string[]) => parts.join('');
const dashes = '-'.repeat(5);
const base64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

const jwt = [base64({ alg: 'HS256' }), base64({ sub: '42', name: 'Nobody' }), alnum(43)].join('.');
const pem = (type: string, body: string) =>
  [`${dashes}BEGIN ${type}${dashes}`, body, `${dashes}END ${type}${dashes}`].join('\n');
const pemBody = `${alnum(64)}\n${alnum(64)}\n${alnum(20)}==`;
const password = join('hun', 'ter', '2x');

function only(kind: SecretKind, count = 1) {
  return { [kind]: count };
}

function found(text: string) {
  const { counts } = redact(text);
  return Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));
}

test.each([
  ['Anthropic', join('sk-', 'ant-', 'api03-', alnum(80))],
  ['OpenAI project', join('sk-', 'proj-', alnum(60))],
  ['OpenAI', join('sk-', alnum(48))],
  ['Stripe', join('sk_', 'live_', alnum(24))],
  ['AWS', join('AK', 'IA', upper(16))],
  ['Google', join('AI', 'za', alnum(35))],
  ['GitHub', join('gh', 'p_', alnum(36))],
  ['GitHub fine-grained', join('github', '_pat_', alnum(22), '_', alnum(59))],
  ['GitLab', join('gl', 'pat-', alnum(20))],
  ['Slack', join('xo', 'xb-', '123456789012-', alnum(24))],
  ['npm', join('np', 'm_', alnum(36))],
  ['SendGrid', join('S', 'G.', alnum(22), '.', alnum(43))],
  ['Hugging Face', join('h', 'f_', alnum(34))],
  ['Telegram', join('123456789', ':A', 'A', alnum(33))],
  ['DigitalOcean', join('do', 'p_v1_', hex(64))],
])('API key: %s', (_, key) => {
  expect(redact(`use ${key} here`).text).toBe('use [redacted: api key] here');
  expect(found(`OPENAI_API_KEY="${key}"`)).toEqual(only('api key'));
});

test('JWTs, also when cut off', () => {
  expect(redact(`cookie=${jwt}; next`).text).toBe('cookie=[redacted: jwt]; next');
  expect(redact(`${jwt.slice(0, -50)}…`).text).toBe('[redacted: jwt]…');
  expect(redact(`Authorization: Bearer ${jwt}`).text).toBe('Authorization: Bearer [redacted: jwt]');
});

test('bearer tokens', () => {
  const token = alnum(32);
  expect(redact(`-H "Authorization: Bearer ${token}"`).text).toBe(
    '-H "Authorization: Bearer [redacted: bearer token]"',
  );
  expect(redact(`send bearer ${token}== now`).text).toBe(
    'send bearer [redacted: bearer token] now',
  );
});

describe('private keys', () => {
  test.each(['PRIVATE KEY', 'RSA PRIVATE KEY', 'OPENSSH PRIVATE KEY', 'PGP PRIVATE KEY BLOCK'])(
    '%s',
    (type) => {
      expect(redact(`a\n${pem(type, pemBody)}\nb`).text).toBe('a\n[redacted: private key]\nb');
    },
  );

  test('on one line with \\n', () => {
    const line = pem('PRIVATE KEY', pemBody).replaceAll('\n', '\\n');
    expect(redact(`{"key":"${line}"}`).text).toBe('{"key":"[redacted: private key]"}');
  });

  test('cut off before the end', () => {
    const cut = pem('PRIVATE KEY', pemBody).slice(0, 110);
    expect(redact(`${cut}…\n\nUser: next prompt`).text).toBe(
      '[redacted: private key]…\n\nUser: next prompt',
    );
  });

  test('two keys keep the text between them', () => {
    const key = pem('PRIVATE KEY', pemBody);
    expect(redact(`${key}\nmiddle\n${key}`).text).toBe(
      '[redacted: private key]\nmiddle\n[redacted: private key]',
    );
  });

  test('a public key and a bare header stay', () => {
    const text = `${pem('PUBLIC KEY', pemBody)}\nlook for ${dashes}BEGIN PRIVATE KEY${dashes} in the file`;
    expect(redact(text).text).toBe(text);
  });
});

test.each([
  [`DB_PASSWORD=${password}`, 'DB_PASSWORD=[redacted: secret]'],
  ['DB_PASSWORD=postgres', 'DB_PASSWORD=[redacted: secret]'],
  [`export APP_SECRET='${password} with spaces'`, "export APP_SECRET='[redacted: secret]'"],
  [`PGPASSWORD=${password} psql -h db`, 'PGPASSWORD=[redacted: secret] psql -h db'],
  [`SECRET_KEY_BASE=${hex(64)}`, 'SECRET_KEY_BASE=[redacted: secret]'],
  [`STRIPE_KEY=${alnum(12)}\nPORT=4000`, 'STRIPE_KEY=[redacted: secret]\nPORT=4000'],
  [`API_KEY="${alnum(20)}…`, 'API_KEY="[redacted: secret]'],
  [`{ apiKey: '${alnum(20)}' }`, "{ apiKey: '[redacted: secret]' }"],
  [`{"password": "${password}"}`, '{"password": "[redacted: secret]"}'],
  [`{\\"password\\":\\"${password}\\"}`, '{\\"password\\":\\"[redacted: secret]\\"}'],
  [`password: ${password}, then`, 'password: [redacted: secret], then'],
  [`?token=${alnum(20)}&page=2`, '?token=[redacted: secret]&page=2'],
  [`login --password ${password} --yes`, 'login --password [redacted: secret] --yes'],
  [`x-api-key: ${alnum(20)}`, 'x-api-key: [redacted: secret]'],
  [`//registry.npmjs.org/:_authToken=${hex(36)}`, '//registry.npmjs.org/:_authToken=[redacted: secret]'],
  [`body: 'password=${password}'`, "body: 'password=[redacted: secret]'"],
])('named secret: %#', (text, expected) => {
  expect(redact(text).text).toBe(expected);
  expect(found(text)).toEqual(only('secret'));
});

test.each([
  [`postgres://admin:${password}@db.example.com:5432/shop`, 'postgres://admin:[redacted: password]@db.example.com:5432/shop'],
  [`redis://:${password}@localhost:6379`, 'redis://:[redacted: password]@localhost:6379'],
  [`mysql://root:p@${password}@db/shop`, 'mysql://root:[redacted: password]@db/shop'],
  [`postgres://root:a/${password}@db/shop`, 'postgres://root:[redacted: password]@db/shop'],
  [`https://${alnum(40)}@github.com/acme/shop.git`, 'https://[redacted: password]@github.com/acme/shop.git'],
  [`DATABASE_URL=postgres://u:${password}@db/shop`, 'DATABASE_URL=postgres://u:[redacted: password]@db/shop'],
  [`curl -s -u admin:${password} https://example.com`, 'curl -s -u admin:[redacted: password] https://example.com'],
  [`Authorization: Basic ${alnum(20)}`, 'Authorization: Basic [redacted: password]'],
])('password in a URL or login: %#', (text, expected) => {
  expect(redact(text).text).toBe(expected);
  expect(found(text)).toEqual(only('password'));
});

test('emails', () => {
  const email = ['sara.ali+news', 'mail.example.com'].join('@');
  expect(redact(`Sara <${email}>, ok.`).text).toBe('Sara <[redacted: email]>, ok.');
  expect(redact(`?to=${email.replace('@', '%40')}&x=1`).text).toBe('?to=[redacted: email]&x=1');
  expect(found(`${email} ${email}`)).toEqual(only('email', 2));
});

test.each([
  ['+20 10', '1234 5678'],
  ['+2010', '12345678'],
  ['+1 (555)', '123-4567'],
  ['+44 20', '7946 0958'],
  ['010', '1234 5678'],
  ['07700', '900123'],
  ['(555)', '123-4567'],
])('phone number: %s %s', (...parts) => {
  const phone = parts.join(' ');
  expect(redact(`Call ${phone}, please.`).text).toBe('Call [redacted: phone], please.');
});

test('phone number with dashes', () => {
  const phone = ['555', '123', '4567'].join('-');
  expect(redact(`Call ${phone}, please.`).text).toBe('Call [redacted: phone], please.');
});

test('phone numbers written after a name', () => {
  const digits = ['1012', '345678'].join('');
  expect(redact(`{ phone: '${digits}' }`).text).toBe("{ phone: '[redacted: phone]' }");
  expect(redact(`https://wa.me/20${digits}`).text).toBe('https://wa.me/[redacted: phone]');
  expect(redact(`tel:0${digits}`).text).toBe('tel:[redacted: phone]');
});

test.each([
  'commit c565ba9 and 21aa0c7f3b1d4e5f60718293a4b5c6d7e8f90123',
  'all digits: 1234567 and 4815162342108151623421081516234210815162',
  'id 3f2504e0-4f89-41d3-9a0c-0305e82c3301 and 12345678-1234-1234-1234-123456789012',
  '2026-12-25, 25/12/2026, 25-12-2026, 01-02-2026, 2026-12-25T10:30:00.000Z and 2026-12-25T10:30:00+02:00',
  '+2026-12-25 was added',
  'v1.2.3, 10.0.19045, 1.0.0-beta.12, react@19.2.0 and pkg@1.0.0-rc.canary',
  '/Users/someone/shop/src/auth/token.ts:42 and ./packages/core/test/password-reset.test.ts',
  '/logs/01012345678.log and logo@2x.png',
  '1766620800 and 1766620800000 ms, 127.0.0.1:4000, 192.168.100.200',
  'git@github.com:acme/shop.git and https://github.com/acme/shop',
  'http://localhost:3000/@vite/client and http://localhost:3000?next=a@b',
  'node_modules/.pnpm/@babel+core@7.29.0/node_modules/@babel/core',
  '12 files changed, 345 insertions(+), 67 deletions(-)',
  'Add patterns for API keys, bearer tokens, JWTs, passwords inside URLs and KEY=value secrets',
  'bearer authentication, risk-assessment-for-the-new-release, sk-loading-spinner-component',
  'const token = getToken(); let password: string; apiKey: z.string(), secret = config.secret1',
  'MAX_TOKENS=4096 TOKEN_LIMIT=20000 PASSWORD_MIN_LENGTH=12 PWD=/Users/someone/shop',
  'max_tokens: 4096, tokens: 200000, queryKey: ["days1234"], key="item-12345678"',
  'API_KEY=$OPENAI_KEY DB_PASSWORD=${DB_PASSWORD} API_KEY=<your-key> TOKEN=$(cat token.txt)',
  'postgres://${DB_USER}:${DB_PASS}@localhost/shop and Authorization: Bearer ${token}',
  'label="Password" placeholder="Enter your password" type="password"',
  'docker run -u 1000:1000 node:22',
])('normal text stays: %s', (text) => {
  expect(redact(text)).toMatchObject({ text });
  expect(found(text)).toEqual({});
});

test('redacting twice changes nothing more', () => {
  const text = [
    `DB_PASSWORD=${password}`,
    `API_KEY=${join('gh', 'p_', alnum(36))}`,
    `Authorization: Bearer ${alnum(32)}`,
    `postgres://admin:${password}@db.example.com/shop`,
    `token: '${jwt}'`,
    pem('PRIVATE KEY', pemBody),
    ['someone', 'example.com'].join('@'),
  ].join('\n');
  const once = redact(text).text;
  expect(once).not.toContain(password);
  expect(redact(once).text).toBe(once);
  expect(found(once)).toEqual({});
});

test('long text without spaces is quick', () => {
  const start = performance.now();
  for (const part of ['a', 'a-', '0', '+1', 'a.', 'eyJ', '-----BEGIN PRIVATE KEY-----', 'curl -u ', 'a://']) {
    redact(part.repeat(200_000 / part.length));
  }
  expect(performance.now() - start).toBeLessThan(5000);
});
