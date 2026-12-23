/*
 * 1.0.7：更新说明解析。
 * lastest.json 里的 notes 是一段文本（可能是多行的 Markdown 风格），
 * 手机上是放在一个 <p> 里直接显示的——空白会被合并，所以原文会糊成一长串。
 * 这里把它拆成「小节标题 + 条目」或「段落」，再交给界面逐行渲染。
 */

/* 返回 { sections: [ { name: string, items: [string] } ], paragraphs: [string] } */
export function parseUpdateNotes(raw) {
  const text = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n').trim();
  const out = { sections: [], paragraphs: [], empty: !text };
  if (!text) return out;

  const sections = [];
  const paragraphs = [];
  let cur = null;
  let para = [];

  function flushPara() {
    if (para.length) { paragraphs.push(para.join(' ')); para = []; }
  }

  text.split('\n').forEach(function (line) {
    const t = line.trim();
    if (!t) { flushPara(); cur = null; return; }
    /* 小节标题：# 标题 / ## 标题 / 【标题】 / 结尾是冒号的短行 */
    let m = t.match(/^#{1,4}\s*(.+)$/) || t.match(/^【(.+)】$/);
    if (m) {
      cur = { name: m[1].trim(), items: [] };
      sections.push(cur);
      return;
    }
    if (/^[-*•]\s+/.test(t) || /^\d+[.)、]\s+/.test(t)) {
      const item = t.replace(/^([-*•]|\d+[.)、])\s+/, '');
      if (!cur) { cur = { name: '', items: [] }; sections.push(cur); }
      cur.items.push(item);
      return;
    }
    /* 短行且以冒号结尾，当小节标题 */
    if (t.length <= 16 && /[:：]$/.test(t)) {
      cur = { name: t.replace(/[:：]$/, ''), items: [] };
      sections.push(cur);
      return;
    }
    para.push(t);
  });
  flushPara();
  out.sections = sections;
  out.paragraphs = paragraphs;
  return out;
}
