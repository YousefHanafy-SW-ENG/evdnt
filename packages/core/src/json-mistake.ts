/**
 * Where a text stops being valid JSON, such as `line 3, column 5: expected a comma or }`. The error
 * of `JSON.parse` is no use here: it often has no position, and it quotes the text, which can hold
 * a token. Returns undefined for valid JSON.
 */
export function findJsonMistake(text: string): string | undefined {
  let at = 0;
  const take = (pattern: RegExp) => {
    const match = new RegExp(pattern, 'y');
    match.lastIndex = at;
    if (!match.test(text)) return false;
    at = match.lastIndex;
    return true;
  };
  const token = (pattern: RegExp) => {
    take(/[ \t\r\n]*/);
    return take(pattern);
  };
  const STRING = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"/;

  /** Each of these returns what was expected at `at`, or undefined if all is well. */
  const list = (end: RegExp, endName: string, entry: () => string | undefined) => {
    if (token(end)) return undefined;
    for (;;) {
      const expected = entry();
      if (expected) return expected;
      if (token(end)) return undefined;
      if (!token(/,/)) return `a comma or ${endName}`;
    }
  };
  const member = () => {
    if (!token(STRING)) return 'a name in double quotes';
    if (!token(/:/)) return 'a colon';
    return value();
  };
  const value = (): string | undefined => {
    if (token(/\{/)) return list(/\}/, '}', member);
    if (token(/\[/)) return list(/\]/, ']', value);
    if (token(STRING) || token(/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/)) {
      return undefined;
    }
    return 'a value, with text in double quotes';
  };

  const expected = value() ?? (token(/$/) ? undefined : 'the end of the file');
  if (!expected) return undefined;
  const before = text.slice(0, at).split('\n');
  return `line ${before.length}, column ${before.at(-1)!.length + 1}: expected ${expected}`;
}
