/**
 * 校对工作台共享的 Markdown 块级保真解析与标签清洗工具。
 */

export function cleanTag(value) {
  return String(value || '').replace(/\s*·\s*L\d+\s*$/i, '').trim();
}

export function isTableRow(line) {
  return /^\s*\|.*\|\s*$/.test(line);
}

export function isTableSep(line) {
  return /^\s*\|(?:\s*:?-{1,}:?\s*\|)+\s*$/.test(line);
}

export function splitTableCells(line) {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return inner.split(/(?<!\\)\|/).map((cell) => {
    const text = cell.trim();
    return { text, origText: text, runs: text ? [{ t: text }] : [] };
  });
}

export function parseBlocks(source) {
  const normalized = String(source || '').replace(/\r\n/g, '\n');
  const trailingMatch = normalized.match(/\n+$/);
  const trailingNewline = trailingMatch ? trailingMatch[0] : '';
  const body = trailingNewline ? normalized.slice(0, -trailingNewline.length) : normalized;
  const lines = body ? body.split('\n') : [];

  const blocks = [];
  let prevEndLine = -1;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() === '') continue;
    const sepBefore = prevEndLine < 0 ? '' : '\n'.repeat(index - prevEndLine);

    const fence = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (fence) {
      const fenceChar = fence[1][0];
      const fenceLen = fence[1].length;
      const closeRe = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
      let end = index + 1;
      let closed = false;
      while (end < lines.length) {
        if (closeRe.test(lines[end])) { closed = true; break; }
        end += 1;
      }
      const lastIdx = closed ? end : lines.length - 1;
      const codeLines = lines.slice(index + 1, closed ? end : lines.length);
      blocks.push({
        kind: 'code',
        raw: lines.slice(index, lastIdx + 1).join('\n'),
        lang: fence[2].trim(),
        code: codeLines.join('\n'),
        line: index + 1,
        sepBefore,
      });
      prevEndLine = lastIdx;
      index = lastIdx;
      continue;
    }

    if (isTableRow(line) && index + 1 < lines.length && isTableSep(lines[index + 1])) {
      let end = index + 1;
      while (end + 1 < lines.length && isTableRow(lines[end + 1])) end += 1;
      const rows = [];
      for (let r = index; r <= end; r += 1) {
        const raw = lines[r];
        rows.push(r === index + 1 ? { isSep: true, raw } : { isSep: false, raw, cells: splitTableCells(raw) });
      }
      blocks.push({ kind: 'table', rows, line: index + 1, sepBefore });
      prevEndLine = end;
      index = end;
      continue;
    }

    const img = line.trim().match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/);
    if (img) {
      blocks.push({
        kind: 'image',
        raw: line.trim(),
        alt: img[1],
        src: img[2],
        title: img[3] || '',
        line: index + 1,
        sepBefore,
      });
      prevEndLine = index;
      continue;
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      blocks.push({ kind: 'hr', raw: line.trim(), text: line.trim(), line: index + 1, sepBefore });
      prevEndLine = index;
      continue;
    }

    const heading = line.match(/^(\s*#{1,6}\s+)(.*)$/);
    if (heading) {
      blocks.push({
        kind: `h${heading[1].trim().length}`,
        prefix: heading[1],
        text: heading[2].trimEnd(),
        line: index + 1,
        sepBefore,
      });
      prevEndLine = index;
      continue;
    }

    const quote = line.match(/^(\s*>\s?)(.*)$/);
    if (quote) {
      blocks.push({ kind: 'quote', prefix: quote[1], text: quote[2].trimEnd(), line: index + 1, sepBefore });
      prevEndLine = index;
      continue;
    }

    const li = line.match(/^(\s*)((?:[-*+]|\d+\.)\s+)(.*)$/);
    if (li) {
      blocks.push({
        kind: 'li',
        prefix: li[1] + li[2],
        indent: li[1].length,
        ordered: /^\d+\./.test(li[2]),
        marker: li[2].trim(),
        text: li[3].trimEnd(),
        line: index + 1,
        sepBefore,
      });
      prevEndLine = index;
      continue;
    }

    blocks.push({ kind: 'p', text: line.trimEnd(), line: index + 1, sepBefore });
    prevEndLine = index;
  }

  return {
    blocks: blocks.map((block, index) => ({ ...block, id: `b${index + 1}` })),
    trailingNewline,
  };
}

export function structureStats(source) {
  const { blocks } = parseBlocks(source);
  const counts = { paragraphs: 0, headings: 0, tables: 0, code_blocks: 0, dividers: 0, images: 0 };
  for (const block of blocks) {
    if (block.kind === 'p') counts.paragraphs += 1;
    else if (/^h[1-6]$/.test(block.kind)) counts.headings += 1;
    else if (block.kind === 'table') counts.tables += 1;
    else if (block.kind === 'code') counts.code_blocks += 1;
    else if (block.kind === 'hr') counts.dividers += 1;
    else if (block.kind === 'image') counts.images += 1;
  }
  return counts;
}
