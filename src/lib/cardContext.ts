/**
 * Splits a typed task line into its title and the context for Claude.
 * The context is the parenthetical that ends the line, nested parentheses included:
 * "Check GRAD filings (GRAD is our calibration process)" gives the title
 * "Check GRAD filings" and the context "GRAD is our calibration process".
 * A line whose parentheses sit elsewhere, or that is nothing but a parenthetical, stays a plain title.
 */
export function splitContext(line: string): { title: string; context?: string } {
  const text = line.trim();
  if (!text.endsWith(')')) return { title: text };
  let depth = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i] === ')') depth++;
    else if (text[i] === '(' && --depth === 0) {
      const title = text.slice(0, i).trim();
      const context = text.slice(i + 1, -1).trim();
      return title && context ? { title, context } : { title: title || text };
    }
  }
  return { title: text };
}
