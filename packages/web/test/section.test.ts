import { expect, test } from 'vitest';
import { EMPTY_SECTION, parseSection, sectionToCopy } from '../src/bullets/section';

const section = { role: 'Developer', company: 'Books & Co', dates: '2025 to 2026', ticked: [] };

test('the copied section is a real list, with safe text', () => {
  const { text, html } = sectionToCopy(section, ['Made a <b>\n faster', 'Second']);
  expect(text).toBe('Developer\nBooks & Co, 2025 to 2026\n\n• Made a <b> faster\n• Second');
  expect(html).toBe(
    '<p><strong>Developer</strong><br>Books &amp; Co, 2025 to 2026</p>' +
      '<ul><li>Made a &lt;b&gt; faster</li><li>Second</li></ul>',
  );
});

test('empty fields leave no trace', () => {
  expect(sectionToCopy(EMPTY_SECTION, ['One'])).toEqual({ text: '• One', html: '<ul><li>One</li></ul>' });
  expect(sectionToCopy({ ...section, role: ' ', company: '' }, ['One']).text).toBe('2025 to 2026\n\n• One');
});

test('what the browser saved is not trusted', () => {
  for (const broken of [undefined, null, 'x', [], { ticked: 'a' }]) expect(parseSection(broken)).toEqual(EMPTY_SECTION);
  expect(parseSection({ role: 1, dates: '2026', ticked: ['a', 2] })).toEqual({ ...EMPTY_SECTION, dates: '2026', ticked: ['a'] });
});
