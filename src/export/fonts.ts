/**
 * Web fonts for exported SVGs. An SVG image can't load fonts from the page, so
 * they're embedded as data URLs. Only the @font-face rules actually needed for
 * the diagram's text (by weight and unicode-range) are included, which keeps a
 * typical export to one or two font files instead of every Inter subset.
 */

type Range = [number, number];

/** Parses a CSS unicode-range value such as "U+0000-00FF, U+0131, U+4??". */
export function parseUnicodeRange(value: string): Range[] {
  const ranges: Range[] = [];
  for (const part of value.split(',')) {
    const m = part.trim().match(/^u\+([0-9a-f?]+)(?:-([0-9a-f]+))?$/i);
    if (!m) continue;
    if (m[2]) ranges.push([parseInt(m[1], 16), parseInt(m[2], 16)]);
    else ranges.push([parseInt(m[1].replace(/\?/g, '0'), 16), parseInt(m[1].replace(/\?/g, 'f'), 16)]);
  }
  return ranges;
}

/** True if any character in `text` falls inside the unicode-range (empty range = every character). */
export function rangeCoversAny(value: string, text: string): boolean {
  if (!value.trim()) return true;
  const ranges = parseUnicodeRange(value);
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (ranges.some(([a, b]) => cp >= a && cp <= b)) return true;
  }
  return false;
}

/** True if a font-weight value ("400" or a variable range like "100 900") includes `weight`. */
export function weightMatches(value: string, weight: number): boolean {
  const nums = value
    .trim()
    .replace('normal', '400')
    .replace('bold', '700')
    .split(/\s+/)
    .map(Number);
  if (nums.some(Number.isNaN)) return true;
  return nums.length === 1 ? nums[0] === weight : weight >= nums[0] && weight <= nums[1];
}

const dataUrlCache = new Map<string, Promise<string>>();

function toDataUrl(url: string): Promise<string> {
  let cached = dataUrlCache.get(url);
  if (!cached) {
    cached = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`Font request failed: ${res.status}`);
        return res.blob();
      })
      .then(
        (blob) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          }),
      );
    cached.catch(() => dataUrlCache.delete(url));
    dataUrlCache.set(url, cached);
  }
  return cached;
}

function fontFaceRules(): CSSFontFaceRule[] {
  const rules: CSSFontFaceRule[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let list: CSSRuleList;
    try {
      list = sheet.cssRules;
    } catch {
      continue; // cross-origin sheet without CORS: can't read it
    }
    for (const rule of Array.from(list)) if (rule instanceof CSSFontFaceRule) rules.push(rule);
  }
  return rules;
}

/**
 * @font-face CSS, with fonts inlined, covering `text` in the given family and
 * weights. Resolves to '' if nothing matches or the fonts can't be fetched, in
 * which case the export falls back to a system font.
 */
export async function embeddedFontCss(family: string, weights: number[], text: string): Promise<string> {
  const wanted = family.toLowerCase();
  const rules = fontFaceRules().filter((rule) => {
    const style = rule.style;
    const fam = style.getPropertyValue('font-family').replace(/["']/g, '').trim().toLowerCase();
    return (
      fam === wanted &&
      weights.some((w) => weightMatches(style.getPropertyValue('font-weight') || '400', w)) &&
      rangeCoversAny(style.getPropertyValue('unicode-range'), text)
    );
  });
  try {
    const css = await Promise.all(
      rules.map(async (rule) => {
        const base = rule.parentStyleSheet?.href ?? document.baseURI;
        const urls = [...rule.cssText.matchAll(/url\((["']?)([^"')]+)\1\)/g)].map((m) => m[2]);
        let text = rule.cssText;
        for (const url of urls) text = text.replace(url, await toDataUrl(new URL(url, base).href));
        return text;
      }),
    );
    return css.join('\n');
  } catch {
    return '';
  }
}
