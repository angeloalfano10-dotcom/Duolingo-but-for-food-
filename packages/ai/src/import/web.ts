// Getting readable text out of a recipe web page, for the importer's link path.
// The parser in parser.ts does the recipe understanding; this only turns HTML into lines.

const BLOCK_END = /<\/(p|div|li|h[1-6]|tr|section|article|ul|ol|table|header|footer|main)>/gi;

export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(BLOCK_END, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

export async function fetchPageText(url: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const response = await fetchImpl(url, {
    redirect: 'follow',
    headers: {
      'user-agent': 'ButterthumbImporter/1.0 (+https://butterthumb.app)',
      accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!response.ok) return '';
  return htmlToText(await response.text());
}
