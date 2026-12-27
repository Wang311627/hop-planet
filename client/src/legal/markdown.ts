/**
 * 极简 Markdown → 结构化块（隐私政策 / 用户协议共用）
 *
 * 只覆盖仓库内两份法务文档用到的语法：标题、段落、引用、列表、表格、分隔线。
 * 不引入第三方解析器：Web 端把块渲染成 DOM，小游戏 Canvas 端按块换行绘制。
 */

export type LegalBlockKind = 'h1' | 'h2' | 'h3' | 'p' | 'quote' | 'li' | 'row' | 'hr';

export interface LegalBlock {
  kind: LegalBlockKind;
  text: string;
  /** 表格行按单元格拆分（Canvas 端可逐列排版） */
  cells?: string[];
}

/** 去掉行内强调标记，保留【待填】等原文占位 */
export function stripInline(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .trim();
}

function isTableSeparator(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export function parseMarkdown(md: string): LegalBlock[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const blocks: LegalBlock[] = [];
  let para: string[] = [];

  const flushPara = (): void => {
    if (para.length > 0) {
      blocks.push({ kind: 'p', text: stripInline(para.join(' ')) });
      para = [];
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();

    if (line.length === 0) {
      flushPara();
      i += 1;
      continue;
    }

    if (/^-{3,}$/.test(line)) {
      flushPara();
      blocks.push({ kind: 'hr', text: '' });
      i += 1;
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      flushPara();
      const level = heading[1].length;
      blocks.push({
        kind: level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3',
        text: stripInline(heading[2]),
      });
      i += 1;
      continue;
    }

    if (line.startsWith('>')) {
      flushPara();
      const quoted: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoted.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ kind: 'quote', text: stripInline(quoted.filter(Boolean).join('\n')) });
      continue;
    }

    if (line.startsWith('|')) {
      flushPara();
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = lines[i]
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => stripInline(c.trim()));
        if (!isTableSeparator(cells)) rows.push(cells);
        i += 1;
      }
      for (const row of rows) {
        blocks.push({ kind: 'row', text: row.join(' · '), cells: row });
      }
      continue;
    }

    const listItem = line.match(/^(?:[-*]|\d+\.)\s+(.*)$/);
    if (listItem) {
      flushPara();
      blocks.push({ kind: 'li', text: stripInline(listItem[1]) });
      i += 1;
      continue;
    }

    para.push(line);
    i += 1;
  }

  flushPara();
  return blocks;
}

/** 把块拼成纯文本（测试 / 复制 / 调试用） */
export function blocksToText(blocks: LegalBlock[]): string {
  return blocks
    .map((b) => {
      if (b.kind === 'li') return `• ${b.text}`;
      if (b.kind === 'row') return b.cells?.join(' | ') ?? b.text;
      return b.text;
    })
    .join('\n');
}
