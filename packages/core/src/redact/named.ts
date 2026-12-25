/** A name, then `=`, `:` or, for command flags, a space. */
const NAME = /(?<![\w$])([A-Za-z_][\w-]{1,80})(\\?["'`]?[ \t]*(?:={1,3}>?|:=?)[ \t]*|[ \t]+)/g;
const QUOTED = /(\\?["'`])((?:(?!\1)(?:\\.|[^\n]))*)/y;
const ENV_VALUE = /[^\s"'`]+/y;
const PLAIN_VALUE = /[^\s"'`,;&)}\]]+/y;

const PASSWORD_WORD = /(?:password|passwd|passphrase|^pass|^pwd)$/;
const SECRET_WORD = /(?:secret|token|apikey|^credentials?)$/;
/** `apiKey` is a secret, `queryKey` is not. */
const KEY_OWNER =
  /^(?:api|secret|private|access|encryption|signing|auth|service|master|account|admin|license)$/;
/** `TOKEN_LIMIT` and `passwordField` describe a secret; they do not hold one. */
const DESCRIPTION =
  /^(?:limit|length|len|name|id|url|uri|file|path|dir|count|ttl|expiry|expires|expiration|age|type|min|max|size|enabled|required|region|version|prefix|header|endpoint|host|field|label|placeholder|policy|in|at)$/;

const PLACEHOLDER =
  /^(?:\$[A-Za-z_{(]|<|\{|%\w+%$|\*+$|x{3,}$|\.{3}|…|\[redacted|your[-_]|process\.env|import\.meta|(?:true|false|null|undefined|none)$|\d{1,3}$)/i;

/** Replaces values by the name in front of them: `DB_PASSWORD=...`, `apiKey: '...'`, `--token ...`. */
export function redactNamedSecrets(text: string, label: () => string): string {
  let result = '';
  let copied = 0;
  NAME.lastIndex = 0;
  for (let match = NAME.exec(text); match; match = NAME.exec(text)) {
    const [, name, separator] = match as unknown as [string, string, string];
    const isFlag = text.slice(match.index - 2, match.index) === '--';
    if (!separator.trim() && !isFlag) continue;
    const kind = classify(name);
    if (!kind) continue;

    // In an env line, NAME=value, the value is a secret whatever it looks like.
    const isEnv = separator === '=' && /^[A-Z0-9_]+$/.test(name);
    let start = NAME.lastIndex;
    let value: string | undefined;
    QUOTED.lastIndex = start;
    const quoted = QUOTED.exec(text);
    if (quoted) {
      start += quoted[1]!.length;
      value = quoted[2]!;
    } else {
      const plain = isEnv ? ENV_VALUE : PLAIN_VALUE;
      plain.lastIndex = start;
      value = plain.exec(text)?.[0];
    }
    if (!value || PLACEHOLDER.test(value)) continue;
    if (!isEnv && !looksSecret(value, kind, quoted !== null)) continue;

    result += text.slice(copied, start) + label();
    copied = start + value.length;
    NAME.lastIndex = copied;
  }
  return result + text.slice(copied);
}

function classify(name: string): 'password' | 'token' | undefined {
  // The shell's current folder, not a password.
  if (/^(?:OLD)?PWD$/.test(name)) return undefined;
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[_-]+/)
    .filter(Boolean);
  if (DESCRIPTION.test(words.at(-1) ?? '')) return undefined;
  if (words.some((w) => PASSWORD_WORD.test(w))) return 'password';
  if (words.some((w) => SECRET_WORD.test(w)) || words.join() === 'authorization') return 'token';
  const isUpper = name === name.toUpperCase();
  const isKey = words.some((word, i) => {
    const owner = words[i - 1];
    if (word !== 'key' || !owner) return false;
    return KEY_OWNER.test(owner) || (isUpper && owner !== 'public');
  });
  return isKey ? 'token' : undefined;
}

/** Tells a literal secret from code and prose, such as `password: string` or `token = getToken()`. */
function looksSecret(value: string, kind: 'password' | 'token', quoted: boolean): boolean {
  if (/\s/.test(value)) return false;
  if (quoted) {
    if (kind === 'password') return value.length >= 4;
    return value.length >= 16 || (value.length >= 8 && /\d/.test(value));
  }
  if (/[.([{]/.test(value) || !/\d/.test(value)) return false;
  return kind === 'password' ? value.length >= 6 : value.length >= 8 && /[A-Za-z]/.test(value);
}
