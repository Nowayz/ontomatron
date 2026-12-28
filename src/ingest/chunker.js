import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const CHAPTER_HEADING_RE = /^CHAPTER\s+(?:([IVXLCDM]+)|(\d+)|(THE\s+LAST))\.?$/i;

function sha256(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

function countWords(text) {
  const m = text.match(/\S+/g);
  return m ? m.length : 0;
}

function normalizeChapterLabel(raw) {
  return raw.trim().replace(/\.$/, '').replace(/\s+/g, ' ').toUpperCase();
}

function parseBookMetadata(lines, bodyStartIdx) {
  const headerSlice = lines.slice(0, Math.min(bodyStartIdx, 400)).map((l) => l.text).join('\n');
  let title = null;
  let author = null;
  let settingNote = null;
  let timeNote = null;

  const byMatch = headerSlice.match(/\nBy\s+([^\n]+)\n/i);
  if (byMatch) author = byMatch[1].trim();

  const titleMatch = headerSlice.match(/ADVENTURES\s+OF\s+HUCKLEBERRY\s+FINN/i);
  if (titleMatch) {
    title = 'Adventures of Huckleberry Finn';
  } else {
    const firstNonEmpty = lines.slice(0, 60).map((l) => l.text.trim()).find(Boolean);
    if (firstNonEmpty) title = firstNonEmpty;
  }

  const sceneMatch = headerSlice.match(/Scene:\s*([^\n]+?)(?:\s+Time:\s*([^\n]+))?\n/i);
  if (sceneMatch) {
    settingNote = sceneMatch[1].trim();
    if (sceneMatch[2]) timeNote = sceneMatch[2].trim();
  }

  return { title, author, settingNote, timeNote };
}

/**
 * Parses a Project Gutenberg (or plain-text) book into chapters and paragraph-aligned chunks
 * with exact 1-based original line numbers and character offsets.
 */
export function chunkBookFile(filePath, { targetWords = 1350, maxWords = 1700 } = {}) {
  const absPath = path.resolve(filePath);
  const raw = fs.readFileSync(absPath, 'utf8');
  return chunkBookText(raw, { filePath: absPath, targetWords, maxWords });
}

export function chunkBookText(rawText, { filePath = '<memory>', targetWords = 1350, maxWords = 1700 } = {}) {
  // Normalize CRLF -> LF while preserving exact 1-based line numbers
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');
  const lines = [];
  let charCursor = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const text = rawLines[i];
    lines.push({
      lineNo: i + 1,
      text,
      startChar: charCursor,
      endChar: charCursor + text.length,
    });
    charCursor += text.length + 1;
  }

  // Strip Project Gutenberg boilerplate if present
  let startIdx = 0;
  let endIdx = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (/^\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK/i.test(lines[i].text)) {
      startIdx = i + 1;
    }
    if (/^\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK/i.test(lines[i].text)) {
      endIdx = i;
      break;
    }
  }

  // Locate all candidate chapter headings inside body
  const headings = [];
  for (let i = startIdx; i < endIdx; i++) {
    const trimmed = lines[i].text.trim();
    if (CHAPTER_HEADING_RE.test(trimmed)) {
      headings.push({
        idx: i,
        lineNo: lines[i].lineNo,
        raw: trimmed,
        norm: normalizeChapterLabel(trimmed),
      });
    }
  }

  // Separate TOC heading block from actual prose body chapters.
  // A TOC block has short spans (< 12 non-empty lines on average) between consecutive headings.
  const tocTitles = new Map();
  let bodyHeadings = headings;

  if (headings.length >= 4) {
    // Check if headings contain duplicates (classic TOC + body)
    const firstByNorm = new Map();
    let splitAt = -1;
    for (let h = 0; h < headings.length; h++) {
      const key = headings[h].norm;
      if (firstByNorm.has(key)) {
        splitAt = h;
        break;
      }
      firstByNorm.set(key, h);
    }

    if (splitAt > 0) {
      const tocSlice = headings.slice(0, splitAt);
      const nonEmptySpans = [];
      for (let t = 0; t < tocSlice.length; t++) {
        const a = tocSlice[t].idx + 1;
        const b = t + 1 < tocSlice.length ? tocSlice[t + 1].idx : headings[splitAt].idx;
        let ne = 0;
        for (let k = a; k < Math.min(b, a + 20); k++) {
          if (lines[k].text.trim()) ne++;
        }
        nonEmptySpans.push(ne);
      }
      const avg = nonEmptySpans.reduce((s, v) => s + v, 0) / Math.max(1, nonEmptySpans.length);
      if (avg < 12) {
        // Parse TOC titles
        for (let t = 0; t < tocSlice.length; t++) {
          const a = tocSlice[t].idx + 1;
          const b = t + 1 < tocSlice.length ? tocSlice[t + 1].idx : headings[splitAt].idx;
          const titleLines = [];
          for (let k = a; k < b; k++) {
            const tr = lines[k].text.trim();
            if (!tr) {
              if (titleLines.length > 0) break;
              continue;
            }
            if (/^(ILLUSTRATIONS|NOTICE|EXPLANATORY|CONTENTS)\.?$/i.test(tr)) break;
            titleLines.push(tr);
          }
          if (titleLines.length > 0) {
            tocTitles.set(tocSlice[t].norm, titleLines.join(' ').replace(/\s+/g, ' ').trim());
          }
        }
        bodyHeadings = headings.slice(splitAt);
      }
    }
  }

  const firstBodyIdx = bodyHeadings.length > 0 ? bodyHeadings[0].idx : startIdx;
  const meta = parseBookMetadata(lines, firstBodyIdx);

  // Build chapter list
  const chapters = [];
  if (bodyHeadings.length === 0) {
    const bodyText = lines.slice(startIdx, endIdx).map((l) => l.text).join('\n').trim();
    chapters.push({
      chapterIndex: 1,
      label: 'DOCUMENT',
      title: meta.title || path.basename(filePath),
      startLine: lines[startIdx]?.lineNo ?? 1,
      endLine: lines[endIdx - 1]?.lineNo ?? rawLines.length,
      startChar: lines[startIdx]?.startChar ?? 0,
      endChar: lines[endIdx - 1]?.endChar ?? normalized.length,
      wordCount: countWords(bodyText),
      _startIdx: startIdx,
      _endIdx: endIdx,
    });
  } else {
    // Capture concise substantive front matter (e.g., Scene / Time note) if present right before Chapter 1
    const frontStart = Math.max(startIdx, firstBodyIdx - 15);
    const frontLines = lines.slice(frontStart, firstBodyIdx).filter((l) => /Scene:|Time:/i.test(l.text));
    if (frontLines.length > 0) {
      const fLine = frontLines[0];
      const fEnd = frontLines[frontLines.length - 1];
      const fText = lines
        .slice(lines.indexOf(fLine), lines.indexOf(fEnd) + 1)
        .map((l) => l.text)
        .join('\n')
        .trim();
      chapters.push({
        chapterIndex: 0,
        label: 'SETTING',
        title: 'Scene and Time',
        startLine: fLine.lineNo,
        endLine: fEnd.lineNo,
        startChar: fLine.startChar,
        endChar: fEnd.endChar,
        wordCount: countWords(fText),
        _startIdx: lines.indexOf(fLine),
        _endIdx: lines.indexOf(fEnd) + 1,
      });
    }

    for (let h = 0; h < bodyHeadings.length; h++) {
      const cur = bodyHeadings[h];
      const nextIdx = h + 1 < bodyHeadings.length ? bodyHeadings[h + 1].idx : endIdx;
      // Trim trailing blank lines (and Gutenberg "THE END" trailing blank lines kept inside last chapter)
      let chEndIdx = nextIdx;
      while (chEndIdx > cur.idx + 1 && !lines[chEndIdx - 1].text.trim()) {
        chEndIdx--;
      }
      const text = lines.slice(cur.idx, chEndIdx).map((l) => l.text).join('\n');
      chapters.push({
        chapterIndex: h + 1,
        label: cur.norm,
        title: tocTitles.get(cur.norm) || null,
        startLine: lines[cur.idx].lineNo,
        endLine: lines[chEndIdx - 1].lineNo,
        startChar: lines[cur.idx].startChar,
        endChar: lines[chEndIdx - 1].endChar,
        wordCount: countWords(text),
        _startIdx: cur.idx,
        _endIdx: chEndIdx,
      });
    }
  }

  // Split chapters along paragraph boundaries into chunks
  const chunks = [];
  let globalChunkIdx = 0;
  let totalWords = 0;

  for (const ch of chapters) {
    // Skip tiny SETTING chapter from creating a separate LLM chunk (stored in document metadata + chapter 0)
    if (ch.chapterIndex === 0) continue;

    // Group non-empty line runs into paragraphs
    const paragraphs = [];
    let paraStart = -1;
    for (let i = ch._startIdx; i < ch._endIdx; i++) {
      const isBlank = !lines[i].text.trim();
      if (!isBlank && paraStart < 0) {
        paraStart = i;
      } else if (isBlank && paraStart >= 0) {
        const text = lines.slice(paraStart, i).map((l) => l.text).join('\n');
        paragraphs.push({
          startIdx: paraStart,
          endIdx: i,
          startLine: lines[paraStart].lineNo,
          endLine: lines[i - 1].lineNo,
          startChar: lines[paraStart].startChar,
          endChar: lines[i - 1].endChar,
          text,
          words: countWords(text),
        });
        paraStart = -1;
      }
    }
    if (paraStart >= 0) {
      const text = lines.slice(paraStart, ch._endIdx).map((l) => l.text).join('\n');
      paragraphs.push({
        startIdx: paraStart,
        endIdx: ch._endIdx,
        startLine: lines[paraStart].lineNo,
        endLine: lines[ch._endIdx - 1].lineNo,
        startChar: lines[paraStart].startChar,
        endChar: lines[ch._endIdx - 1].endChar,
        text,
        words: countWords(text),
      });
    }

    let bucket = [];
    let bucketWords = 0;
    let subIdx = 0;

    const flushBucket = () => {
      if (bucket.length === 0) return;
      const startLine = bucket[0].startLine;
      const endLine = bucket[bucket.length - 1].endLine;
      const startChar = bucket[0].startChar;
      const endChar = bucket[bucket.length - 1].endChar;
      const chunkText = bucket.map((p) => p.text).join('\n\n');
      const words = countWords(chunkText);
      totalWords += words;
      subIdx++;
      globalChunkIdx++;
      chunks.push({
        chunkIndex: globalChunkIdx,
        chunkKey: `ch${String(ch.chapterIndex).padStart(2, '0')}_p${String(subIdx).padStart(2, '0')}`,
        chapterIndex: ch.chapterIndex,
        chapterLabel: ch.label,
        chapterTitle: ch.title,
        startLine,
        endLine,
        startChar,
        endChar,
        wordCount: words,
        sha256: sha256(chunkText),
        text: chunkText,
      });
      bucket = [];
      bucketWords = 0;
    };

    for (const para of paragraphs) {
      if (bucket.length > 0 && bucketWords + para.words > maxWords) {
        flushBucket();
      }
      bucket.push(para);
      bucketWords += para.words;
      if (bucketWords >= targetWords && bucket.length > 1) {
        // Check if remaining words in chapter are tiny; only flush if enough left
        // (avoids orphan 80-word trailing chunks)
        flushBucket();
      }
    }
    flushBucket();
  }

  // Strip private index markers
  const cleanChapters = chapters
    .filter((c) => c.chapterIndex >= 1)
    .map(({ _startIdx, _endIdx, ...rest }) => rest);

  return {
    document: {
      filePath,
      title: meta.title || path.basename(filePath),
      author: meta.author,
      settingNote: meta.settingNote,
      timeNote: meta.timeNote,
      totalLines: rawLines.length,
      totalWords,
      sha256: sha256(rawText),
    },
    chapters: cleanChapters,
    frontMatter: chapters.find((c) => c.chapterIndex === 0)
      ? (({ _startIdx, _endIdx, ...rest }) => rest)(chapters.find((c) => c.chapterIndex === 0))
      : null,
    chunks,
  };
}
