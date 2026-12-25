import { redactNamedSecrets } from './named';
import { PATTERNS } from './patterns';

export const SECRET_KINDS = [
  'private key',
  'password',
  'jwt',
  'api key',
  'bearer token',
  'secret',
  'email',
  'phone',
] as const;

export type SecretKind = (typeof SECRET_KINDS)[number];

export interface Redaction {
  text: string;
  /** How many items of each kind were replaced. */
  counts: Record<SecretKind, number>;
}

/** Replaces secrets and personal details with labels such as `[redacted: api key]`. */
export function redact(text: string): Redaction {
  const counts = Object.fromEntries(SECRET_KINDS.map((k) => [k, 0])) as Redaction['counts'];
  const label = (kind: SecretKind) => {
    counts[kind]++;
    return `[redacted: ${kind}]`;
  };

  // Order matters: a value that two rules match gets the label of the first one.
  let result = text;
  for (const { kind, regex } of PATTERNS.secrets) result = result.replace(regex, () => label(kind));
  result = redactNamedSecrets(result, () => label('secret'));
  for (const { kind, regex } of PATTERNS.personal) result = result.replace(regex, () => label(kind));
  return { text: result, counts };
}
