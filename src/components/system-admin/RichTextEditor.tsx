import React, { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Indent,
  Outdent,
  List,
  ListOrdered,
  Link2,
  Image as ImageIcon,
  Video,
  RemoveFormatting,
  Upload,
  Check,
  X
} from 'lucide-react';

const ALLOWED_VIDEO_EMBED_HOSTS = new Set([
  'www.youtube.com',
  'youtube.com',
  'www.youtube-nocookie.com',
  'player.vimeo.com'
]);

const SAFE_STYLE_PROPS = new Set([
  'font-size',
  'text-align',
  'margin',
  'margin-left',
  'margin-right',
  'margin-top',
  'margin-bottom',
  'padding-left',
  'font-weight',
  'font-style',
  'text-decoration',
  'max-width',
  'width',
  'height',
  'border-radius',
  'aspect-ratio',
  'display'
]);

const FORBIDDEN_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'OBJECT',
  'EMBED',
  'APPLET',
  'FORM',
  'INPUT',
  'BUTTON',
  'TEXTAREA',
  'SELECT',
  'META',
  'LINK',
  'BASE',
  'SVG',
  'MATH',
  'FRAME',
  'FRAMESET'
]);

export function isSafeWebUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function isSafeImageSrc(rawSrc: string): boolean {
  const trimmed = String(rawSrc || '').trim();
  if (!trimmed) return false;
  if (/^data:image\/(png|jpeg|jpg|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeVideoSrc(rawSrc: string): boolean {
  const trimmed = String(rawSrc || '').trim();
  if (!trimmed) return false;
  if (/^data:video\/(mp4|webm|ogg);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeAttachmentUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  if (
    /^data:(application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.[^;]+|application\/vnd\.ms-[^;]+|text\/plain|text\/csv|application\/zip|application\/x-zip-compressed|image\/(png|jpeg|jpg|gif|webp));base64,[a-z0-9+/=\s]+$/i.test(
      trimmed
    )
  ) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function extractEmbedVideoUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (/^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
        return `https://www.youtube-nocookie.com/embed/${id}`;
      }
    }
    if (host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com' || host === 'www.youtube-nocookie.com') {
      let id = parsed.searchParams.get('v') || '';
      if (!id && parsed.pathname.startsWith('/embed/')) {
        id = parsed.pathname.replace('/embed/', '').split('/')[0];
      } else if (!id && parsed.pathname.startsWith('/shorts/')) {
        id = parsed.pathname.replace('/shorts/', '').split('/')[0];
      }
      if (/^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
        return `https://www.youtube-nocookie.com/embed/${id}`;
      }
    }
    if (host === 'vimeo.com' || host === 'www.vimeo.com' || host === 'player.vimeo.com') {
      const parts = parsed.pathname.split('/').filter(Boolean);
      const id = parts[parts.length - 1] || '';
      if (/^\d{4,15}$/.test(id)) {
        return `https://player.vimeo.com/video/${id}`;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function sanitizeInlineStyle(styleText: string): string {
  const safeParts: string[] = [];
  for (const decl of styleText.split(';')) {
    const idx = decl.indexOf(':');
    if (idx === -1) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (!SAFE_STYLE_PROPS.has(prop)) continue;
    if (/url\s*\(|expression\s*\(|javascript:/i.test(val)) continue;
    safeParts.push(`${prop}: ${val}`);
  }
  return safeParts.join('; ');
}

export function plainTextToRichHtml(raw: string): string {
  const str = String(raw || '');
  if (!str.trim()) return '';
  if (/<(p|div|br|h[1-6]|ul|ol|li|strong|em|b|i|u|a|img|video|iframe|figure|span)\b/i.test(str)) {
    return str;
  }
  const container = document.createElement('div');
  const lines = str.split(/\r?\n/);
  for (const line of lines) {
    const p = document.createElement('p');
    if (line.trim()) {
      p.textContent = line;
    } else {
      p.appendChild(document.createElement('br'));
    }
    container.appendChild(p);
  }
  return container.innerHTML;
}

export function sanitizeRichHtml(rawHtml: string): string {
  const normalized = plainTextToRichHtml(rawHtml);
  if (!normalized) return '';
  const parser = new DOMParser();
  const doc = parser.parseFromString(normalized, 'text/html');

  const cleanNode = (el: Element) => {
    const tag = el.tagName.toUpperCase();
    if (FORBIDDEN_TAGS.has(tag)) {
      el.remove();
      return;
    }

    if (tag === 'IFRAME') {
      const src = el.getAttribute('src') || '';
      let validEmbed = false;
      try {
        const parsed = new URL(src);
        validEmbed =
          parsed.protocol === 'https:' &&
          ALLOWED_VIDEO_EMBED_HOSTS.has(parsed.hostname.toLowerCase()) &&
          (parsed.pathname.startsWith('/embed/') || parsed.pathname.startsWith('/video/'));
      } catch {
        validEmbed = false;
      }
      if (!validEmbed) {
        el.remove();
        return;
      }
    }

    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction' || name === 'xmlns') {
        el.removeAttribute(attr.name);
        continue;
      }
      if (name === 'style') {
        const cleanStyle = sanitizeInlineStyle(attr.value);
        if (cleanStyle) el.setAttribute('style', cleanStyle);
        else el.removeAttribute('style');
        continue;
      }
      if (tag === 'A' && name === 'href') {
        if (!isSafeWebUrl(attr.value)) {
          el.removeAttribute('href');
        }
        continue;
      }
      if (tag === 'IMG' && name === 'src') {
        if (!isSafeImageSrc(attr.value)) {
          el.remove();
          return;
        }
        continue;
      }
      if ((tag === 'VIDEO' || tag === 'SOURCE') && name === 'src') {
        if (!isSafeVideoSrc(attr.value)) {
          el.remove();
          return;
        }
        continue;
      }
      if (
        !['href', 'target', 'rel', 'src', 'alt', 'title', 'controls', 'allowfullscreen', 'referrerpolicy', 'class', 'style'].includes(
          name
        )
      ) {
        el.removeAttribute(attr.name);
      }
    }

    if (tag === 'A') {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
      el.setAttribute('class', 'text-indigo-700 dark:text-indigo-300 underline font-medium');
    }
    if (tag === 'IFRAME') {
      el.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      el.setAttribute('allowfullscreen', 'true');
    }
    if (tag === 'VIDEO') {
      el.setAttribute('controls', 'true');
    }

    for (const child of Array.from(el.children)) {
      cleanNode(child);
    }
  };

  for (const child of Array.from(doc.body.children)) {
    cleanNode(child);
  }
  return doc.body.innerHTML;
}

export function stripHtmlToText(rawHtml: string): string {
  const str = String(rawHtml || '');
  if (!str.trim()) return '';
  const doc = new DOMParser().parseFromString(str, 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

interface RichTextEditorProps {
  articleKey: string;
  value: string;
  onChange: (html: string) => void;
  onNotify?: (msg: string, isError?: boolean) => void;
}

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  articleKey,
  value,
  onChange,
  onNotify
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);

  const [activePopover, setActivePopover] = useState<'none' | 'link' | 'image' | 'video'>('none');
  const [fontSizeSelect, setFontSizeSelect] = useState('15px');

  // Popover form fields
  const [linkUrl, setLinkUrl] = useState('');
  const [linkText, setLinkText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [videoUrl, setVideoUrl] = useState('');

  const lastEmittedRef = useRef<string>('');

  // Sync editor DOM when switching article or when external DB load updates value
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (value === lastEmittedRef.current && el.innerHTML !== '') return;
    const html = sanitizeRichHtml(value || '');
    if (el.innerHTML !== html) {
      el.innerHTML = html;
      lastEmittedRef.current = value || '';
    }
  }, [articleKey, value]);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el) return;
    const html = el.innerHTML;
    lastEmittedRef.current = html;
    onChange(html);
  };

  const saveCurrentSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
      return sel.toString();
    }
    return '';
  };

  const restoreSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const runExecCommand = (command: string, arg?: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand(command, false, arg);
    emitChange();
  };

  const applyFontSize = (pxSize: string) => {
    setFontSizeSelect(pxSize);
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed && el.contains(sel.anchorNode)) {
      document.execCommand('fontSize', false, '7');
      const fonts = el.querySelectorAll('font[size="7"]');
      fonts.forEach(fontEl => {
        const span = document.createElement('span');
        span.style.fontSize = pxSize;
        while (fontEl.firstChild) {
          span.appendChild(fontEl.firstChild);
        }
        fontEl.parentNode?.replaceChild(span, fontEl);
      });
      emitChange();
    } else {
      // Apply heading/size block fallback when cursor has no selection
      if (pxSize === '26px') runExecCommand('formatBlock', 'h2');
      else if (pxSize === '20px') runExecCommand('formatBlock', 'h3');
      else runExecCommand('formatBlock', 'p');
    }
  };

  const openPopover = (mode: 'link' | 'image' | 'video') => {
    const selectedText = saveCurrentSelection();
    if (activePopover === mode) {
      setActivePopover('none');
      return;
    }
    if (mode === 'link') {
      setLinkText(selectedText);
      setLinkUrl('');
    } else if (mode === 'image') {
      setImageUrl('');
      setImageAlt('');
    } else if (mode === 'video') {
      setVideoUrl('');
    }
    setActivePopover(mode);
  };

  const insertHtmlNodeAtCursor = (node: HTMLElement) => {
    const el = editorRef.current;
    if (!el) return;
    restoreSelection();
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(node);
      range.setStartAfter(node);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      el.appendChild(node);
    }
    emitChange();
  };

  const handleConfirmLink = () => {
    const url = linkUrl.trim();
    if (!isSafeWebUrl(url)) {
      onNotify?.('กรุณากรอก URL ที่ถูกต้องขึ้นต้นด้วย https:// หรือ http://', true);
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.className = 'text-indigo-700 dark:text-indigo-300 underline font-medium';
    anchor.textContent = linkText.trim() || url;
    insertHtmlNodeAtCursor(anchor);
    setActivePopover('none');
    setLinkUrl('');
    setLinkText('');
  };

  const insertImageElement = (src: string, altText: string) => {
    if (!isSafeImageSrc(src)) {
      onNotify?.('ลิงก์รูปภาพไม่ถูกต้อง กรุณาใช้ไฟล์รูปภาพหรือลิงก์ https://', true);
      return;
    }
    const figure = document.createElement('figure');
    figure.style.margin = '12px 0';
    const img = document.createElement('img');
    img.src = src;
    img.alt = altText || 'ภาพประกอบบทความ';
    img.style.maxWidth = '100%';
    img.style.borderRadius = '12px';
    img.style.display = 'block';
    figure.appendChild(img);
    insertHtmlNodeAtCursor(figure);
    setActivePopover('none');
    setImageUrl('');
    setImageAlt('');
  };

  const handleConfirmVideo = (directSrc?: string) => {
    const raw = (directSrc || videoUrl).trim();
    if (!raw) {
      onNotify?.('กรุณากรอกลิงก์วิดีโอ YouTube / Vimeo หรือเลือกไฟล์วิดีโอ', true);
      return;
    }
    const embedUrl = extractEmbedVideoUrl(raw);
    const wrapper = document.createElement('div');
    wrapper.style.margin = '12px 0';

    if (embedUrl) {
      const iframe = document.createElement('iframe');
      iframe.src = embedUrl;
      iframe.style.width = '100%';
      iframe.style.aspectRatio = '16 / 9';
      iframe.style.borderRadius = '12px';
      iframe.setAttribute('allowfullscreen', 'true');
      iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      wrapper.appendChild(iframe);
      insertHtmlNodeAtCursor(wrapper);
      setActivePopover('none');
      setVideoUrl('');
      return;
    }

    if (isSafeVideoSrc(raw)) {
      const video = document.createElement('video');
      video.src = raw;
      video.controls = true;
      video.style.maxWidth = '100%';
      video.style.borderRadius = '12px';
      wrapper.appendChild(video);
      insertHtmlNodeAtCursor(wrapper);
      setActivePopover('none');
      setVideoUrl('');
      return;
    }

    onNotify?.('รองรับลิงก์ YouTube, Vimeo หรือไฟล์/ลิงก์ MP4, WebM', true);
  };

  const toolbarBtnClass =
    'p-1.5 rounded-lg border border-transparent hover:border-slate-300 dark:hover:border-slate-600 hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition cursor-pointer inline-flex items-center justify-center shrink-0';

  return (
    <div className="border border-slate-300 dark:border-slate-600 rounded-xl overflow-hidden bg-white dark:bg-slate-900 focus-within:border-amber-500 transition">
      {/* Formatting Toolbar */}
      <div className="px-2.5 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center gap-1">
        {/* Text Style: Bold / Italic / Underline */}
        <button
          type="button"
          title="ตัวหนา (Bold)"
          onMouseDown={e => e.preventDefault()}
          onClick={() => runExecCommand('bold')}
          className={toolbarBtnClass}
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="ตัวเอียง (Italic)"
          onMouseDown={e => e.preventDefault()}
          onClick={() => runExecCommand('italic')}
          className={toolbarBtnClass}
        >
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="ขีดเส้นใต้ (Underline)"
          onMouseDown={e => e.preventDefault()}
          onClick={() => runExecCommand('underline')}
          className={toolbarBtnClass}
        >
          <Underline className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-slate-300 mx-1" />

        {/* Font Size Selector */}
        <select
          aria-label="ขนาดตัวอักษร"
          value={fontSizeSelect}
          onChange={e => applyFontSize(e.target.value)}
          className="px-2 py-1 border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-amber-500 cursor-pointer"
          title="ขนาดอักษร (เลือกข้อความก่อนปรับขนาด หรือปรับระดับหัวข้อ)"
        >
          <option value="13px">อักษรเล็ก (13px)</option>
          <option value="15px">อักษรปกติ (15px)</option>
          <option value="18px">อักษรกลาง (18px)</option>
          <option value="20px">หัวข้อย่อย (20px)</option>
          <option value="26px">หัวข้อใหญ่ (26px)</option>
        </select>

        <div className="w-px h-5 bg-slate-300 mx-1" />

        {/* Paragraph Alignment & Indent */}
        <button
          type="button"
          title="จัดย่อหน้าชิดซ้าย"
          onMouseDown={e => e.preventDefault()}
          onClick={() => runExecCommand('justifyLeft')}
          className={toolbarBtnClass}
        >
          <AlignLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="จัดย่อหน้ากึ่งกลาง"
          onMouseDown={e => e.preventDefault()}
          onClick={() => runExecCommand('justifyCenter')}
          className={toolbarBtnClass}
        >
          <AlignCenter className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="จัดย่อหน้าชิดขวา"
          onMouseDown={e => e.preventDefault()}
          onClick={() => runExecCommand('justifyRight')}
          className={toolbarBtnClass}
        >
          <AlignRight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="จัดย่อหน้าเต็มแนว"
          onMouseDown={e => e.preventDefault()}
          onClick={() => runExecCommand('justifyFull')}
          className={toolbarBtnClass}
        >
          <AlignJustify className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="เพิ่มการเยื้องย่อหน้า (Indent)"
          onMouseDown={e => e.preventDefault()}
          onClick={() => runExecCommand('indent')}
          className={toolbarBtnClass}
        >
          <Indent className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="ลดการเยื้องย่อหน้า (Outdent)"
          onMouseDown={e => e.preventDefault()}
          onClick={() => runExecCommand('outdent')}
          className={toolbarBtnClass}
        >
          <Outdent className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-slate-300 mx-1" />

        {/* Lists */}
        <button
          type="button"
          title="รายการแบบจุด"
          onMouseDown={e => e.preventDefault()}
          onClick={() => runExecCommand('insertUnorderedList')}
          className={toolbarBtnClass}
        >
          <List className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="รายการลำดับตัวเลข"
          onMouseDown={e => e.preventDefault()}
          onClick={() => runExecCommand('insertOrderedList')}
          className={toolbarBtnClass}
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-slate-300 mx-1" />

        {/* Insert Link / Image / Video */}
        <button
          type="button"
          onMouseDown={e => e.preventDefault()}
          onClick={() => openPopover('link')}
          className={`px-2 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
            activePopover === 'link'
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Link2 className="w-3.5 h-3.5" />
          <span>ใส่ลิงก์</span>
        </button>

        <button
          type="button"
          onMouseDown={e => e.preventDefault()}
          onClick={() => openPopover('image')}
          className={`px-2 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
            activePopover === 'image'
              ? 'bg-amber-600 text-white border-amber-600'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <ImageIcon className="w-3.5 h-3.5" />
          <span>แทรกรูปภาพ</span>
        </button>

        <button
          type="button"
          onMouseDown={e => e.preventDefault()}
          onClick={() => openPopover('video')}
          className={`px-2 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
            activePopover === 'video'
              ? 'bg-slate-900 dark:bg-slate-700 text-white border-slate-900'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Video className="w-3.5 h-3.5" />
          <span>แทรกวิดีโอ</span>
        </button>

        <button
          type="button"
          title="ล้างการจัดรูปแบบข้อความที่เลือก"
          onMouseDown={e => e.preventDefault()}
          onClick={() => runExecCommand('removeFormat')}
          className={`${toolbarBtnClass} ml-auto`}
        >
          <RemoveFormatting className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Inline Insert Link Popover */}
      {activePopover === 'link' && (
        <div className="p-3 bg-indigo-50/70 dark:bg-indigo-950/40 border-b border-indigo-200 dark:border-indigo-800/70 flex flex-wrap items-end gap-2 text-xs">
          <div className="flex-1 min-w-[160px] space-y-1">
            <label className="font-semibold text-slate-700 dark:text-slate-200 block text-[11px]">ข้อความที่แสดง</label>
            <input
              type="text"
              value={linkText}
              onChange={e => setLinkText(e.target.value)}
              placeholder="เช่น คลิกดูรายละเอียดเพิ่มเติม"
              className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
            />
          </div>
          <div className="flex-[1.5] min-w-[200px] space-y-1">
            <label className="font-semibold text-slate-700 dark:text-slate-200 block text-[11px]">URL ปลายทาง *</label>
            <input
              type="url"
              value={linkUrl}
              onChange={e => setLinkUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-mono text-slate-800 dark:text-slate-100"
            />
          </div>
          <button
            type="button"
            onClick={handleConfirmLink}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            <span>แทรกลิงก์</span>
          </button>
          <button
            type="button"
            onClick={() => setActivePopover('none')}
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Inline Insert Image Popover */}
      {activePopover === 'image' && (
        <div className="p-3 bg-amber-50/70 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/70 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-800 dark:text-slate-100">แทรกรูปภาพประกอบลงในเนื้อหาบทความ</span>
            <label className="px-3 py-1.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-amber-400" />
              <span>อัปโหลดรูปภาพจากเครื่อง</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 5 * 1024 * 1024) {
                    onNotify?.('ไฟล์รูปภาพต้องมีขนาดไม่เกิน 5 MB', true);
                    return;
                  }
                  const reader = new FileReader();
                  reader.onload = ev => {
                    const dataUrl = ev.target?.result as string;
                    if (dataUrl) insertImageElement(dataUrl, imageAlt || file.name);
                  };
                  reader.readAsDataURL(file);
                }}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-[1.5] min-w-[200px] space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200 block text-[11px]">หรือวาง URL รูปภาพ</label>
              <input
                type="url"
                value={imageUrl}
                onChange={e => setImageUrl(e.target.value)}
                placeholder="https://.../photo.jpg"
                className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-mono text-slate-800 dark:text-slate-100"
              />
            </div>
            <div className="flex-1 min-w-[140px] space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200 block text-[11px]">คำอธิบายภาพ (Alt)</label>
              <input
                type="text"
                value={imageAlt}
                onChange={e => setImageAlt(e.target.value)}
                placeholder="เช่น ภาพกิจกรรมสัปดาห์ห้องสมุด"
                className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
              />
            </div>
            <button
              type="button"
              onClick={() => insertImageElement(imageUrl.trim(), imageAlt.trim())}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              <span>แทรกรูปจาก URL</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePopover('none')}
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Inline Insert Video Popover */}
      {activePopover === 'video' && (
        <div className="p-3 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700/80 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-800 dark:text-slate-100">แทรกวิดีโอประกอบในเนื้อหา (YouTube / Vimeo / ไฟล์วิดีโอ)</span>
            <label className="px-3 py-1.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-amber-400" />
              <span>อัปโหลดไฟล์ MP4 / WebM</span>
              <input
                type="file"
                accept="video/mp4,video/webm,video/ogg"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 10 * 1024 * 1024) {
                    onNotify?.('ไฟล์วิดีโอที่อัปโหลดต้องมีขนาดไม่เกิน 10 MB (แนะนำใช้ลิงก์ YouTube สำหรับวิดีโอขนาดใหญ่)', true);
                    return;
                  }
                  const reader = new FileReader();
                  reader.onload = ev => {
                    const dataUrl = ev.target?.result as string;
                    if (dataUrl) handleConfirmVideo(dataUrl);
                  };
                  reader.readAsDataURL(file);
                }}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-[240px] space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200 block text-[11px]">
                วางลิงก์ YouTube, Vimeo หรือ URL วิดีโอ MP4
              </label>
              <input
                type="url"
                value={videoUrl}
                onChange={e => setVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... หรือ https://youtu.be/..."
                className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-mono text-slate-800 dark:text-slate-100"
              />
            </div>
            <button
              type="button"
              onClick={() => handleConfirmVideo()}
              className="px-3 py-1.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5 text-amber-400" />
              <span>แทรกวิดีโอ</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePopover('none')}
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Rich ContentEditable Surface */}
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        onInput={emitChange}
        onBlur={emitChange}
        data-placeholder="พิมพ์เนื้อหาบทความ ข่าวสารกิจกรรม หรือจัดรูปแบบตัวหนา/เอียง ย่อหน้า ลิงก์ รูปภาพ และวิดีโอได้ที่นี่..."
        className="min-h-[260px] max-h-[540px] overflow-y-auto px-4 py-3 text-[15px] text-slate-800 dark:text-slate-100 leading-relaxed focus:outline-none [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:my-2 [&_h3]:text-lg [&_h3]:font-bold [&_h3]:my-1.5 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_a]:text-indigo-700 [&_a]:underline empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400"
      />
    </div>
  );
};
