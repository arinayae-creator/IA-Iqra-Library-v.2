import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Images,
  Newspaper,
  Paperclip,
  Search,
  User,
  X,
} from 'lucide-react';
import {
  ArticleNewsItem,
  DEFAULT_ARTICLES_NEWS,
  filterLegacySampleArticles,
  loadPortalConfigFromDb,
  savePortalConfigToDb,
} from '../types/systemAdminPortal';

interface OpacArticleDetailPageProps {
  articleId: string | null;
  books: any[];
  uiLang: 'th' | 'en';
  onBack: () => void;
  onSelectArticle: (articleId: string) => void;
  onInspectBook: (book: any) => void;
}

function isArticleCurrentlyPublished(a: ArticleNewsItem): boolean {
  const status = a.publishStatus || (a.isPublished ? 'published' : 'draft');
  if (status === 'draft' || status === 'archived') return false;
  const nowMs = Date.now();
  if (status === 'scheduled' && a.scheduledAt) {
    const schedMs = Date.parse(a.scheduledAt);
    if (Number.isFinite(schedMs) && schedMs > nowMs) return false;
  }
  if (a.expiresAt) {
    const expMs = Date.parse(a.expiresAt);
    if (Number.isFinite(expMs) && expMs < nowMs) return false;
  }
  return Boolean(a.isPublished || status === 'published' || status === 'scheduled');
}

function isSafeMediaUrl(url: string): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return false;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (trimmed.startsWith('/')) return true;
  return false;
}

function extractArticleGalleryImages(article: ArticleNewsItem): string[] {
  const seen = new Set<string>();
  const images: string[] = [];

  const push = (raw?: string) => {
    const clean = String(raw || '').trim();
    if (!clean || !isSafeMediaUrl(clean) || seen.has(clean)) return;
    seen.add(clean);
    images.push(clean);
  };

  push(article.coverImageUrl);
  if (Array.isArray(article.galleryImages)) {
    for (const img of article.galleryImages) push(img);
  }
  if (Array.isArray(article.attachments)) {
    for (const att of article.attachments) {
      if (att?.mimeType?.startsWith('image/') && att?.dataUrl) {
        push(att.dataUrl);
      }
    }
  }
  // Also collect embedded safe <img> tags from rich HTML content if present
  const content = String(article.content || '');
  const imgRegex = /<img[^>]+src=["']([^"']+)["'][^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = imgRegex.exec(content)) !== null) {
    push(m[1]);
  }

  return images;
}

function sanitizeRichHtml(rawHtml: string): string {
  const input = String(rawHtml || '');
  if (!input.trim()) return '';

  // Plain text fallback (no HTML tags) -> convert newlines cleanly
  if (!/<[a-z][\s\S]*>/i.test(input)) {
    return input
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n\n+/g, '</p><p>')
      .replace(/\n/g, '<br />')
      .replace(/^/, '<p>')
      .replace(/$/, '</p>');
  }

  if (typeof DOMParser === 'undefined') {
    return input
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/\son\w+="[^"]*"/gi, '')
      .replace(/\son\w+='[^']*'/gi, '')
      .replace(/javascript:/gi, '');
  }

  const ALLOWED_TAGS = new Set([
    'P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'UL', 'OL', 'LI',
    'H1', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'A', 'IMG', 'SPAN', 'DIV',
    'HR', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'FIGURE', 'FIGCAPTION',
  ]);

  const doc = new DOMParser().parseFromString(input, 'text/html');
  const walk = (node: Node) => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        const tag = el.tagName.toUpperCase();
        if (!ALLOWED_TAGS.has(tag)) {
          if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED') {
            el.remove();
          } else {
            // Unwrap disallowed formatting tags while keeping inner text/nodes
            walk(el);
            const frag = document.createDocumentFragment();
            while (el.firstChild) frag.appendChild(el.firstChild);
            el.replaceWith(frag);
          }
          continue;
        }
        // Strip unsafe attributes
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          if (name.startsWith('on') || name === 'style' || name === 'srcdoc') {
            el.removeAttribute(attr.name);
            continue;
          }
          if (tag === 'A' && name === 'href') {
            const href = attr.value.trim();
            if (!/^https?:\/\//i.test(href) && !/^mailto:/i.test(href) && !href.startsWith('/')) {
              el.removeAttribute('href');
            } else {
              el.setAttribute('target', '_blank');
              el.setAttribute('rel', 'noopener noreferrer');
            }
          } else if (tag === 'IMG' && name === 'src') {
            if (!isSafeMediaUrl(attr.value)) {
              el.remove();
              break;
            }
            el.setAttribute('referrerpolicy', 'no-referrer');
            el.setAttribute('class', 'rounded-xl my-4 max-h-[480px] object-contain border border-slate-200 dark:border-slate-700');
          } else if (!['href', 'src', 'alt', 'title', 'target', 'rel', 'referrerpolicy', 'class'].includes(name)) {
            el.removeAttribute(attr.name);
          }
        }
        walk(el);
      }
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

function formatThaiOrEnDate(dateStr?: string, isEn = false): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString(isEn ? 'en-US' : 'th-TH', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export const OpacArticleDetailPage: React.FC<OpacArticleDetailPageProps> = ({
  articleId,
  books,
  uiLang,
  onBack,
  onSelectArticle,
  onInspectBook,
}) => {
  const isEn = uiLang === 'en';
  const [articles, setArticles] = useState<ArticleNewsItem[]>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_articles_news');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return filterLegacySampleArticles(parsed);
      }
    } catch {}
    return DEFAULT_ARTICLES_NEWS;
  });

  const [sidebarQuery, setSidebarQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    const reload = (forceRefresh = false) => {
      loadPortalConfigFromDb<ArticleNewsItem[]>(
        'articles_news',
        'iab_sys_articles_news',
        DEFAULT_ARTICLES_NEWS,
        { forceRefresh }
      ).then((data) => {
        if (active && Array.isArray(data)) {
          setArticles(filterLegacySampleArticles(data));
        }
      });
    };

    reload(true);

    const onUpdated = (e: Event) => {
      const custom = e as CustomEvent<ArticleNewsItem[]>;
      if (Array.isArray(custom.detail)) {
        setArticles(filterLegacySampleArticles(custom.detail));
      } else {
        reload(true);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'iab_sys_articles_news' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) setArticles(parsed);
        } catch {}
      }
    };

    window.addEventListener('iab_articles_news_updated', onUpdated);
    window.addEventListener('storage', onStorage);
    return () => {
      active = false;
      window.removeEventListener('iab_articles_news_updated', onUpdated);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const publishedArticles = useMemo(() => {
    return articles
      .filter(isArticleCurrentlyPublished)
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return String(b.publishedAt || '').localeCompare(String(a.publishedAt || ''));
      });
  }, [articles]);

  const activeArticle = useMemo(() => {
    if (!articleId) return null;
    return publishedArticles.find((a) => a.id === articleId) || articles.find((a) => a.id === articleId) || null;
  }, [articleId, publishedArticles, articles]);

  // Increment view count once per opened article id
  useEffect(() => {
    if (!activeArticle?.id) return;
    const viewKey = `iab_article_viewed_${activeArticle.id}`;
    try {
      if (sessionStorage.getItem(viewKey)) return;
      sessionStorage.setItem(viewKey, '1');
    } catch {}
    const next = articles.map((item) =>
      item.id === activeArticle.id
        ? { ...item, views: (item.views || 0) + 1, lastViewedAt: new Date().toISOString() }
        : item
    );
    setArticles(next);
    void savePortalConfigToDb(
      'articles_news',
      'iab_sys_articles_news',
      next,
      'iab_articles_news_updated'
    ).then((savedOk) => {
      if (!savedOk) {
        console.warn('[OpacArticleDetailPage] บันทึกยอดเข้าชมบทความลงฐานข้อมูลไม่สำเร็จ (เก็บในเครื่องชั่วคราว)');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeArticle?.id]);

  // Reset lightbox when switching articles
  useEffect(() => {
    setLightboxIndex(null);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [articleId]);

  const galleryImages = useMemo(() => {
    return activeArticle ? extractArticleGalleryImages(activeArticle) : [];
  }, [activeArticle]);

  // Keyboard navigation in lightbox
  useEffect(() => {
    if (lightboxIndex === null || galleryImages.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIndex(null);
      if (e.key === 'ArrowRight') {
        setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % galleryImages.length));
      }
      if (e.key === 'ArrowLeft') {
        setLightboxIndex((prev) =>
          prev === null ? null : (prev - 1 + galleryImages.length) % galleryImages.length
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, galleryImages.length]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of publishedArticles) {
      const cat = String(item.category || 'ข่าวประชาสัมพันธ์').trim();
      map.set(cat, (map.get(cat) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [publishedArticles]);

  const recentPosts = useMemo(() => {
    return [...publishedArticles]
      .sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')))
      .slice(0, 5);
  }, [publishedArticles]);

  const filteredDirectory = useMemo(() => {
    const q = sidebarQuery.trim().toLowerCase();
    return publishedArticles.filter((item) => {
      if (selectedCategory && item.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (Array.isArray(item.tags) && item.tags.some((t) => t.toLowerCase().includes(q)))
      );
    });
  }, [publishedArticles, sidebarQuery, selectedCategory]);

  const showDirectoryMode = !activeArticle || Boolean(sidebarQuery.trim()) || Boolean(selectedCategory);

  const sanitizedBodyHtml = useMemo(() => {
    if (!activeArticle) return '';
    return sanitizeRichHtml(activeArticle.content || '');
  }, [activeArticle]);

  const nonImageAttachments = useMemo(() => {
    if (!activeArticle?.attachments) return [];
    return activeArticle.attachments.filter((att) => !att.mimeType?.startsWith('image/'));
  }, [activeArticle]);

  return (
    <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      {/* Top Navigation / Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isEn ? 'Back to Home' : 'กลับหน้าหลัก'}</span>
          </button>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">/</span>
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('');
              setSidebarQuery('');
              if (activeArticle) {
                onSelectArticle('');
              }
            }}
            className="hover:text-blue-600 dark:hover:text-blue-400 font-medium transition cursor-pointer"
          >
            {isEn ? 'News & Articles' : 'ข่าวสารและบทความห้องสมุด'}
          </button>
          {activeArticle && !showDirectoryMode && (
            <>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">/</span>
              <span className="text-slate-700 dark:text-slate-200 font-semibold truncate max-w-[260px] sm:max-w-md">
                {activeArticle.title}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Main 2-Column Layout: LEFT Sidebar (Image 3) + RIGHT Article Content & Bento Gallery (Image 2) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* LEFT SIDEBAR (3 clean cards matching Image 3: Search, Categories, Recent Posts) */}
        <aside className="lg:col-span-4 xl:col-span-3 space-y-5 order-2 lg:order-1 lg:sticky lg:top-20">
          {/* Card 1: Search */}
          <div className="bg-[#f4f5fa] dark:bg-slate-900/90 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {isEn ? 'Search' : 'ค้นหาบทความ'}
              </h3>
              <div className="w-12 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-full mt-2" />
            </div>
            <div className="relative">
              <input
                type="text"
                value={sidebarQuery}
                onChange={(e) => setSidebarQuery(e.target.value)}
                placeholder={isEn ? 'Search articles here...' : 'ค้นหาข่าวสารหรือบทความ...'}
                className="w-full pl-4 pr-10 py-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200/90 dark:border-slate-700 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
              {sidebarQuery ? (
                <button
                  type="button"
                  onClick={() => setSidebarQuery('')}
                  aria-label="ล้างคำค้น"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              )}
            </div>
          </div>

          {/* Card 2: Categories */}
          <div className="bg-[#f4f5fa] dark:bg-slate-900/90 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {isEn ? 'Categories' : 'หมวดหมู่บทความ'}
                </h3>
                <div className="w-14 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-full mt-2" />
              </div>
              {selectedCategory && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('')}
                  className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {isEn ? 'Reset' : 'ทั้งหมด'}
                </button>
              )}
            </div>

            <ul className="space-y-1">
              {categoryCounts.map(([cat, count]) => {
                const isSelected = selectedCategory === cat;
                return (
                  <li key={cat}>
                    <button
                      type="button"
                      onClick={() => setSelectedCategory(isSelected ? '' : cat)}
                      className={`w-full flex items-center justify-between py-2 px-2.5 rounded-lg text-sm transition cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 text-white font-semibold'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <span className="truncate">{cat}</span>
                      <span
                        className={`text-xs font-mono tabular-nums shrink-0 ${
                          isSelected ? 'text-blue-100' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        ({count})
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Card 3: Recent Posts */}
          <div className="bg-[#f4f5fa] dark:bg-slate-900/90 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {isEn ? 'Recent Posts' : 'บทความล่าสุด'}
              </h3>
              <div className="w-14 h-0.5 bg-blue-600 dark:bg-blue-400 rounded-full mt-2" />
            </div>

            <div className="space-y-3.5">
              {recentPosts.map((post) => {
                const thumb = post.coverImageUrl || post.galleryImages?.[0] || '';
                const isCurrent = activeArticle?.id === post.id && !showDirectoryMode;
                return (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => {
                      setSelectedCategory('');
                      setSidebarQuery('');
                      onSelectArticle(post.id);
                    }}
                    className={`w-full text-left flex items-start gap-3 p-1.5 -mx-1.5 rounded-xl transition cursor-pointer group ${
                      isCurrent
                        ? 'bg-white dark:bg-slate-800 shadow-2xs'
                        : 'hover:bg-white/80 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="w-16 h-14 rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0 flex items-center justify-center">
                      {thumb && isSafeMediaUrl(thumb) ? (
                        <img
                          src={thumb}
                          alt={post.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      ) : (
                        <Newspaper className="w-5 h-5 text-slate-400 dark:text-slate-500" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <Calendar className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span className="truncate">{formatThaiOrEnDate(post.publishedAt, isEn)}</span>
                      </div>
                      <p
                        className={`text-xs sm:text-[13px] font-bold leading-snug line-clamp-2 transition-colors ${
                          isCurrent
                            ? 'text-blue-700 dark:text-blue-300'
                            : 'text-slate-800 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400'
                        }`}
                      >
                        {post.title}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* RIGHT MAIN CONTENT */}
        <article className="lg:col-span-8 xl:col-span-9 order-1 lg:order-2 space-y-6">
          {showDirectoryMode ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-7 space-y-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100">
                    {selectedCategory
                      ? selectedCategory
                      : sidebarQuery.trim()
                        ? isEn
                          ? `Search results for "${sidebarQuery}"`
                          : `ผลการค้นหา "${sidebarQuery}"`
                        : isEn
                          ? 'All Library News & Articles'
                          : 'ข่าวสาร บทความ และประชาสัมพันธ์ทั้งหมด'}
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    {isEn ? `Found ${filteredDirectory.length} articles` : `พบทั้งหมด ${filteredDirectory.length} รายการ`}
                  </p>
                </div>
                {(selectedCategory || sidebarQuery.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory('');
                      setSidebarQuery('');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    {isEn ? 'Clear Filter' : 'ล้างตัวกรอง'}
                  </button>
                )}
              </div>

              {filteredDirectory.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  {isEn ? 'No articles match your filter.' : 'ไม่พบบทความหรือข่าวสารที่ตรงกับเงื่อนไข'}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {filteredDirectory.map((item) => {
                    const thumb = item.coverImageUrl || item.galleryImages?.[0] || '';
                    const photoCount = extractArticleGalleryImages(item).length;
                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          setSelectedCategory('');
                          setSidebarQuery('');
                          onSelectArticle(item.id);
                        }}
                        className="group rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900 hover:border-blue-400 dark:hover:border-blue-500 transition cursor-pointer flex flex-col"
                      >
                        <div className="relative h-44 bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          {thumb && isSafeMediaUrl(thumb) ? (
                            <img
                              src={thumb}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-300 dark:text-slate-600">
                              <Newspaper className="w-10 h-10" />
                            </div>
                          )}
                          {photoCount > 1 && (
                            <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-slate-950/70 text-white text-[11px] font-semibold inline-flex items-center gap-1">
                              <Images className="w-3 h-3" /> {photoCount}
                            </span>
                          )}
                        </div>
                        <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                          <div className="space-y-1.5">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-blue-600 dark:text-blue-400">{item.category}</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatThaiOrEnDate(item.publishedAt, isEn)}</span>
                            </div>
                            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 line-clamp-2 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                              {item.title}
                            </h2>
                            <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                              {item.summary}
                            </p>
                          </div>
                          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                            <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                              {item.views || 0} {isEn ? 'views' : 'ครั้ง'}
                            </span>
                            <span className="font-bold text-blue-600 dark:text-blue-400">
                              {isEn ? 'Read more →' : 'อ่านต่อ →'}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : activeArticle ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-8 space-y-6 shadow-xs">
              {/* Image 2 Bento Photo Collage (when article has 1 or more images) */}
              {galleryImages.length === 1 && (
                <button
                  type="button"
                  onClick={() => setLightboxIndex(0)}
                  className="block w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 cursor-pointer group"
                >
                  <img
                    src={galleryImages[0]}
                    alt={activeArticle.title}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-[440px] object-cover group-hover:scale-[1.01] transition-transform duration-300"
                  />
                </button>
              )}

              {galleryImages.length === 2 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {galleryImages.map((src, idx) => (
                    <button
                      key={`gal2_${idx}`}
                      type="button"
                      onClick={() => setLightboxIndex(idx)}
                      className="relative h-64 sm:h-72 rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer group"
                    >
                      <img
                        src={src}
                        alt={`${activeArticle.title} (${idx + 1})`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </button>
                  ))}
                </div>
              )}

              {galleryImages.length === 3 && (
                <div className="grid grid-cols-1 sm:grid-cols-4 sm:grid-rows-2 gap-2.5 sm:h-[380px]">
                  <button
                    type="button"
                    onClick={() => setLightboxIndex(0)}
                    className="sm:col-span-2 sm:row-span-2 h-60 sm:h-full rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer group"
                  >
                    <img
                      src={galleryImages[0]}
                      alt={`${activeArticle.title} (1)`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </button>
                  {[1, 2].map((idx) => (
                    <button
                      key={`gal3_${idx}`}
                      type="button"
                      onClick={() => setLightboxIndex(idx)}
                      className="sm:col-span-2 h-44 sm:h-full rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer group"
                    >
                      <img
                        src={galleryImages[idx]}
                        alt={`${activeArticle.title} (${idx + 1})`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </button>
                  ))}
                </div>
              )}

              {galleryImages.length >= 4 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 sm:grid-rows-2 gap-2.5 sm:h-[400px]">
                  {/* Large Left Tile (spans 2 cols x 2 rows — Image 2) */}
                  <button
                    type="button"
                    onClick={() => setLightboxIndex(0)}
                    className="col-span-2 sm:row-span-2 h-64 sm:h-full rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer group"
                  >
                    <img
                      src={galleryImages[0]}
                      alt={`${activeArticle.title} (1)`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </button>

                  {/* Top-Right Wide Tile (spans 2 cols x 1 row) */}
                  <button
                    type="button"
                    onClick={() => setLightboxIndex(1)}
                    className="col-span-2 h-44 sm:h-full rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer group"
                  >
                    <img
                      src={galleryImages[1]}
                      alt={`${activeArticle.title} (2)`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </button>

                  {/* Bottom-Right Left Tile */}
                  <button
                    type="button"
                    onClick={() => setLightboxIndex(2)}
                    className="col-span-1 h-36 sm:h-full rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer group"
                  >
                    <img
                      src={galleryImages[2]}
                      alt={`${activeArticle.title} (3)`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </button>

                  {/* Bottom-Right Right Tile with "ดูทั้งหมด / View all" dark overlay */}
                  <button
                    type="button"
                    onClick={() => setLightboxIndex(3)}
                    className="relative col-span-1 h-36 sm:h-full rounded-2xl overflow-hidden bg-slate-900 cursor-pointer group"
                  >
                    <img
                      src={galleryImages[3]}
                      alt={`${activeArticle.title} (4)`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-slate-950/55 group-hover:bg-slate-950/45 transition-colors flex flex-col items-center justify-center text-white px-2">
                      <span className="text-sm sm:text-base font-bold underline underline-offset-4">
                        {isEn ? 'View all' : 'ดูทั้งหมด'}
                      </span>
                      {galleryImages.length > 4 && (
                        <span className="text-xs font-medium text-white/85 mt-0.5 tabular-nums">
                          +{galleryImages.length - 4} {isEn ? 'photos' : 'ภาพ'}
                        </span>
                      )}
                    </div>
                  </button>
                </div>
              )}

              {/* Article Metadata & Title */}
              <header className="space-y-3 border-b border-slate-100 dark:border-slate-800 pb-5">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory(activeArticle.category)}
                    className="font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {activeArticle.category}
                  </button>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    {formatThaiOrEnDate(activeArticle.publishedAt, isEn)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <User className="w-3.5 h-3.5 text-slate-400" />
                    {activeArticle.author || 'บรรณารักษ์ห้องสมุด'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Eye className="w-3.5 h-3.5 text-slate-400" />
                    {activeArticle.views || 0} {isEn ? 'views' : 'ครั้ง'}
                  </span>
                </div>

                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 leading-snug">
                  {activeArticle.title}
                </h1>

                {activeArticle.summary && (
                  <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                    {activeArticle.summary}
                  </p>
                )}
              </header>

              {/* Sanitized Article Content */}
              <div
                className="prose prose-slate dark:prose-invert max-w-none text-sm sm:text-[15px] leading-relaxed text-slate-700 dark:text-slate-200 space-y-3"
                dangerouslySetInnerHTML={{ __html: sanitizedBodyHtml }}
              />

              {/* Tags row (clickable filter links, clean inline styling) */}
              {Array.isArray(activeArticle.tags) && activeArticle.tags.length > 0 && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-500 dark:text-slate-400">
                    {isEn ? 'Tags:' : 'คำสำคัญ:'}
                  </span>
                  {activeArticle.tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setSidebarQuery(tag)}
                      className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              )}

              {/* Non-Image File Attachments */}
              {nonImageAttachments.length > 0 && (
                <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <Paperclip className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>{isEn ? 'Downloadable Attachments' : 'เอกสารแนบดาวน์โหลด'}</span>
                  </h2>
                  <div className="flex flex-wrap gap-2.5">
                    {nonImageAttachments.map((att) => (
                      <a
                        key={att.id}
                        href={att.dataUrl}
                        download={att.name}
                        className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:border-blue-400 text-xs font-semibold text-slate-800 dark:text-slate-100 transition"
                      >
                        <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span>{att.name}</span>
                        <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Linked Books */}
              {Array.isArray(activeArticle.linkedBooks) && activeArticle.linkedBooks.length > 0 && (
                <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span>{isEn ? 'Related Books in Catalog' : 'หนังสือที่เกี่ยวข้องในห้องสมุด'}</span>
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {activeArticle.linkedBooks.map((lb) => (
                      <button
                        key={lb.id}
                        type="button"
                        onClick={() => {
                          const found = books.find((b) => String(b.id) === String(lb.id));
                          if (found) onInspectBook(found);
                        }}
                        className="text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 hover:border-amber-400 dark:hover:border-amber-500 bg-slate-50/70 dark:bg-slate-800/60 transition cursor-pointer flex items-center gap-3"
                      >
                        {lb.cover_image && isSafeMediaUrl(lb.cover_image) ? (
                          <img
                            src={lb.cover_image}
                            alt={lb.title}
                            referrerPolicy="no-referrer"
                            className="w-11 h-14 rounded-md object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                          />
                        ) : (
                          <div className="w-11 h-14 rounded-md bg-slate-200 dark:bg-slate-700 flex items-center justify-center shrink-0">
                            <BookOpen className="w-4 h-4 text-slate-500" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {lb.title}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {lb.author || '-'} · {isEn ? 'Call No.' : 'เลขเรียก'} {lb.call_number || '-'}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </article>
      </div>

      {/* Fullscreen Lightbox Gallery Modal */}
      {lightboxIndex !== null && galleryImages.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex flex-col items-center justify-center p-4"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative w-full max-w-5xl flex flex-col items-center gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between text-white text-xs sm:text-sm">
              <span className="font-semibold tabular-nums">
                {lightboxIndex + 1} / {galleryImages.length}
              </span>
              <button
                type="button"
                onClick={() => setLightboxIndex(null)}
                aria-label="ปิดแกลเลอรี"
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative w-full flex items-center justify-center">
              {galleryImages.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxIndex((lightboxIndex - 1 + galleryImages.length) % galleryImages.length)
                  }
                  aria-label="ภาพก่อนหน้า"
                  className="absolute left-2 sm:left-4 z-10 p-2.5 rounded-full bg-slate-900/75 hover:bg-slate-900 text-white border border-white/20 cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}

              <img
                src={galleryImages[lightboxIndex]}
                alt={`ภาพที่ ${lightboxIndex + 1}`}
                referrerPolicy="no-referrer"
                className="max-h-[72vh] max-w-full rounded-2xl object-contain shadow-2xl"
              />

              {galleryImages.length > 1 && (
                <button
                  type="button"
                  onClick={() => setLightboxIndex((lightboxIndex + 1) % galleryImages.length)}
                  aria-label="ภาพถัดไป"
                  className="absolute right-2 sm:right-4 z-10 p-2.5 rounded-full bg-slate-900/75 hover:bg-slate-900 text-white border border-white/20 cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>

            {galleryImages.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto max-w-full py-1 px-2">
                {galleryImages.map((thumb, idx) => (
                  <button
                    key={`lb_thumb_${idx}`}
                    type="button"
                    onClick={() => setLightboxIndex(idx)}
                    className={`w-16 h-12 rounded-lg overflow-hidden border-2 shrink-0 transition cursor-pointer ${
                      idx === lightboxIndex ? 'border-white scale-105' : 'border-transparent opacity-60 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={thumb}
                      alt={`ภาพย่อ ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
