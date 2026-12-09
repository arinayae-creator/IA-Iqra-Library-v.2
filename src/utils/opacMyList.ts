export interface OpacMyListEntry {
  key: string;
  bookId: string;
  title: string;
  author?: string;
  cover_image?: string;
  call_number?: string;
  isbn?: string;
  accession_no?: string;
  barcode?: string;
  storage_location?: string;
  library_branch?: string;
  savedBookmark: boolean;
  savedFavorite: boolean;
  savedAt: string;
}

export const OPAC_MY_LIST_LEGACY_KEY = 'iab_opac_my_list';
export const OPAC_MY_LIST_STORAGE_KEY = 'iab_opac_my_list_v2';
export const OPAC_MY_LIST_EVENT = 'iab_opac_my_list_updated';

export function buildOpacBookListKey(book: any): string {
  return String(book?.id || book?.accession_no || book?.barcode || book?.title || '').trim();
}

export function readOpacMyList(): OpacMyListEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const rawV2 = localStorage.getItem(OPAC_MY_LIST_STORAGE_KEY);
    let entries: OpacMyListEntry[] = [];
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      if (Array.isArray(parsed)) {
        entries = parsed
          .filter((item) => item && typeof item === 'object' && String(item.key || item.bookId || '').trim())
          .map((item) => ({
            key: String(item.key || item.bookId || '').trim(),
            bookId: String(item.bookId || item.key || '').trim(),
            title: String(item.title || '').trim(),
            author: String(item.author || '').trim(),
            cover_image: String(item.cover_image || '').trim(),
            call_number: String(item.call_number || '').trim(),
            isbn: String(item.isbn || '').trim(),
            accession_no: String(item.accession_no || '').trim(),
            barcode: String(item.barcode || '').trim(),
            storage_location: String(item.storage_location || '').trim(),
            library_branch: String(item.library_branch || '').trim(),
            savedBookmark: Boolean(item.savedBookmark),
            savedFavorite: Boolean(item.savedFavorite),
            savedAt: String(item.savedAt || new Date().toISOString()),
          }))
          .filter((item) => item.savedBookmark || item.savedFavorite);
      }
    }

    // Merge legacy string-key list if present
    const rawLegacy = localStorage.getItem(OPAC_MY_LIST_LEGACY_KEY);
    if (rawLegacy) {
      const parsedLegacy = JSON.parse(rawLegacy);
      if (Array.isArray(parsedLegacy) && parsedLegacy.length > 0) {
        const existingKeys = new Set(entries.map((e) => e.key));
        let mutated = false;
        for (const k of parsedLegacy) {
          const cleanKey = String(k || '').trim();
          if (cleanKey && !existingKeys.has(cleanKey)) {
            entries.push({
              key: cleanKey,
              bookId: cleanKey,
              title: '',
              savedBookmark: false,
              savedFavorite: true,
              savedAt: new Date().toISOString(),
            });
            existingKeys.add(cleanKey);
            mutated = true;
          }
        }
        if (mutated) {
          localStorage.setItem(OPAC_MY_LIST_STORAGE_KEY, JSON.stringify(entries));
        }
      }
    }

    return entries;
  } catch {
    return [];
  }
}

function writeOpacMyList(entries: OpacMyListEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    const cleaned = entries.filter((e) => e.savedBookmark || e.savedFavorite);
    localStorage.setItem(OPAC_MY_LIST_STORAGE_KEY, JSON.stringify(cleaned));
    localStorage.setItem(
      OPAC_MY_LIST_LEGACY_KEY,
      JSON.stringify(cleaned.map((e) => e.key))
    );
    window.dispatchEvent(new CustomEvent(OPAC_MY_LIST_EVENT, { detail: { count: cleaned.length } }));
  } catch {
    // Ignore storage quota errors
  }
}

export function getOpacMyListStatus(bookKey: string): {
  savedBookmark: boolean;
  savedFavorite: boolean;
  isSaved: boolean;
} {
  const cleanKey = String(bookKey || '').trim();
  if (!cleanKey) return { savedBookmark: false, savedFavorite: false, isSaved: false };
  const found = readOpacMyList().find((e) => e.key === cleanKey || e.bookId === cleanKey);
  if (!found) return { savedBookmark: false, savedFavorite: false, isSaved: false };
  return {
    savedBookmark: Boolean(found.savedBookmark),
    savedFavorite: Boolean(found.savedFavorite),
    isSaved: Boolean(found.savedBookmark || found.savedFavorite),
  };
}

export function toggleOpacMyListItem(
  book: any,
  channel: 'bookmark' | 'favorite'
): { savedBookmark: boolean; savedFavorite: boolean; isSaved: boolean; added: boolean } {
  const key = buildOpacBookListKey(book);
  if (!key) {
    return { savedBookmark: false, savedFavorite: false, isSaved: false, added: false };
  }
  const current = readOpacMyList();
  const idx = current.findIndex((e) => e.key === key || e.bookId === key);
  const nowIso = new Date().toISOString();

  if (idx >= 0) {
    const prev = current[idx];
    const nextBookmark = channel === 'bookmark' ? !prev.savedBookmark : prev.savedBookmark;
    const nextFavorite = channel === 'favorite' ? !prev.savedFavorite : prev.savedFavorite;
    const added = channel === 'bookmark' ? nextBookmark : nextFavorite;
    if (!nextBookmark && !nextFavorite) {
      current.splice(idx, 1);
    } else {
      current[idx] = {
        ...prev,
        bookId: String(book?.id || prev.bookId || key),
        title: String(book?.title || prev.title || '').trim(),
        author: String(book?.author || prev.author || '').trim(),
        cover_image: String(book?.cover_image || prev.cover_image || '').trim(),
        call_number: String(book?.call_number || prev.call_number || '').trim(),
        isbn: String(book?.isbn || prev.isbn || '').trim(),
        accession_no: String(book?.accession_no || prev.accession_no || '').trim(),
        barcode: String(book?.barcode || prev.barcode || '').trim(),
        storage_location: String(book?.storage_location || prev.storage_location || '').trim(),
        library_branch: String(book?.library_branch || prev.library_branch || '').trim(),
        savedBookmark: nextBookmark,
        savedFavorite: nextFavorite,
        savedAt: added ? nowIso : prev.savedAt,
      };
    }
    writeOpacMyList(current);
    return {
      savedBookmark: nextBookmark,
      savedFavorite: nextFavorite,
      isSaved: nextBookmark || nextFavorite,
      added,
    };
  }

  const nextEntry: OpacMyListEntry = {
    key,
    bookId: String(book?.id || key),
    title: String(book?.title || '').trim(),
    author: String(book?.author || '').trim(),
    cover_image: String(book?.cover_image || '').trim(),
    call_number: String(book?.call_number || '').trim(),
    isbn: String(book?.isbn || '').trim(),
    accession_no: String(book?.accession_no || '').trim(),
    barcode: String(book?.barcode || '').trim(),
    storage_location: String(book?.storage_location || '').trim(),
    library_branch: String(book?.library_branch || '').trim(),
    savedBookmark: channel === 'bookmark',
    savedFavorite: channel === 'favorite',
    savedAt: nowIso,
  };
  writeOpacMyList([nextEntry, ...current]);
  return {
    savedBookmark: nextEntry.savedBookmark,
    savedFavorite: nextEntry.savedFavorite,
    isSaved: true,
    added: true,
  };
}

export function removeOpacMyListItem(bookKey: string): OpacMyListEntry[] {
  const cleanKey = String(bookKey || '').trim();
  const next = readOpacMyList().filter((e) => e.key !== cleanKey && e.bookId !== cleanKey);
  writeOpacMyList(next);
  return next;
}
