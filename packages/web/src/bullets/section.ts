/** The CV section that Resume bullets builds, as the browser remembers it. */
export interface Section {
  role: string;
  company: string;
  dates: string;
  /** Ids of the ticked entries. */
  ticked: string[];
}

export const EMPTY_SECTION: Section = { role: '', company: '', dates: '', ticked: [] };

/** Reads what was saved. It can be from another version of evdnt, so nothing in it is trusted. */
export function parseSection(saved: unknown): Section {
  if (typeof saved !== 'object' || saved === null) return EMPTY_SECTION;
  const { role, company, dates, ticked } = saved as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  return {
    role: text(role),
    company: text(company),
    dates: text(dates),
    ticked: Array.isArray(ticked) ? ticked.filter((id) => typeof id === 'string') : [],
  };
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The section to paste: `html` becomes a real list in Word and Google Docs. Empty fields are left out. */
export function sectionToCopy(section: Section, bullets: string[]): { text: string; html: string } {
  const role = section.role.trim();
  const place = [section.company.trim(), section.dates.trim()].filter(Boolean).join(', ');
  // A line break inside a bullet would break the list.
  const lines = bullets.map((bullet) => bullet.replace(/\s+/g, ' ').trim());

  const head = [role, place].filter(Boolean).join('\n');
  const text = [head, lines.map((line) => `• ${line}`).join('\n')].filter(Boolean).join('\n\n');
  const htmlHead = [role && `<strong>${escapeHtml(role)}</strong>`, escapeHtml(place)].filter(Boolean).join('<br>');
  const html =
    (htmlHead && `<p>${htmlHead}</p>`) + `<ul>${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`;
  return { text, html };
}
