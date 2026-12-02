export interface StaffAvatarPreset {
  id: string;
  label: string;
  bg: string;
  bgAccent: string;
  skin: string;
  hair: string;
  shirt: string;
  shirtAccent: string;
  accessory?: 'glasses' | 'hijab' | 'grad_cap' | 'headset' | 'bowtie' | 'beard' | 'hat';
  hairStyle?: 'short' | 'bob' | 'curly' | 'long' | 'parted' | 'spiky' | 'bun';
}

export const STAFF_AVATAR_PRESETS: StaffAvatarPreset[] = [
  { id: 'av_01', label: 'บรรณารักษ์ชาย 1', bg: '#ef4444', bgAccent: '#dc2626', skin: '#f5cba7', hair: '#1e293b', shirt: '#f8fafc', shirtAccent: '#cbd5e1', accessory: 'beard', hairStyle: 'short' },
  { id: 'av_02', label: 'บรรณารักษ์หญิง (ฮิญาบชมพู)', bg: '#eab308', bgAccent: '#ca8a04', skin: '#f3c6a5', hair: '#a855f7', shirt: '#7e22ce', shirtAccent: '#a855f7', accessory: 'hijab', hairStyle: 'long' },
  { id: 'av_03', label: 'อาจารย์บรรณารักษ์', bg: '#8b5cf6', bgAccent: '#7c3aed', skin: '#e5a97c', hair: '#ec4899', shirt: '#10b981', shirtAccent: '#059669', accessory: 'beard', hairStyle: 'curly' },
  { id: 'av_04', label: 'ผู้เชี่ยวชาญระบบ', bg: '#cbd5e1', bgAccent: '#94a3b8', skin: '#f5cba7', hair: '#92400e', shirt: '#f1f5f9', shirtAccent: '#0ea5e9', accessory: 'glasses', hairStyle: 'parted' },
  { id: 'av_05', label: 'นักวิชาการศึกษา', bg: '#60a5fa', bgAccent: '#3b82f6', skin: '#fde2c8', hair: '#fbbf24', shirt: '#ef4444', shirtAccent: '#f87171', accessory: 'grad_cap', hairStyle: 'bob' },
  { id: 'av_06', label: 'เจ้าหน้าที่ภาคสนาม', bg: '#84cc16', bgAccent: '#65a30d', skin: '#d49a6a', hair: '#334155', shirt: '#facc15', shirtAccent: '#64748b', hairStyle: 'short' },
  { id: 'av_07', label: 'บรรณารักษ์หญิง (ฮิญาบฟ้า)', bg: '#06b6d4', bgAccent: '#0891b2', skin: '#f5cba7', hair: '#0284c7', shirt: '#1e3a8a', shirtAccent: '#38bdf8', accessory: 'hijab', hairStyle: 'long' },
  { id: 'av_08', label: 'เจ้าหน้าที่ไอที', bg: '#1d4ed8', bgAccent: '#1e40af', skin: '#fde2c8', hair: '#f97316', shirt: '#ef4444', shirtAccent: '#ffffff', accessory: 'glasses', hairStyle: 'spiky' },
  { id: 'av_09', label: 'บรรณารักษ์บริการ', bg: '#38bdf8', bgAccent: '#0284c7', skin: '#a97142', hair: '#3b2416', shirt: '#1e40af', shirtAccent: '#60a5fa', hairStyle: 'curly' },
  { id: 'av_10', label: 'ผู้ดูแลฐานข้อมูล', bg: '#14b8a6', bgAccent: '#0d9488', skin: '#f3c6a5', hair: '#1e293b', shirt: '#0f172a', shirtAccent: '#2dd4bf', accessory: 'headset', hairStyle: 'short' },
  { id: 'av_11', label: 'ผู้อำนวยการห้องสมุด', bg: '#64748b', bgAccent: '#475569', skin: '#b9835b', hair: '#e2e8f0', shirt: '#1e3a8a', shirtAccent: '#f8fafc', accessory: 'glasses', hairStyle: 'short' },
  { id: 'av_12', label: 'บรรณารักษ์อาวุโส', bg: '#6366f1', bgAccent: '#4f46e5', skin: '#f5cba7', hair: '#cbd5e1', shirt: '#38bdf8', shirtAccent: '#facc15', accessory: 'hat', hairStyle: 'short' },
  { id: 'av_13', label: 'บรรณารักษ์วิเคราะห์หมวดหมู่', bg: '#0284c7', bgAccent: '#0369a1', skin: '#e8b48a', hair: '#1e3a8a', shirt: '#e2e8f0', shirtAccent: '#94a3b8', accessory: 'glasses', hairStyle: 'bun' },
  { id: 'av_14', label: 'เจ้าหน้าที่จัดหาฯ', bg: '#3b82f6', bgAccent: '#2563eb', skin: '#fde2c8', hair: '#dc2626', shirt: '#fef08a', shirtAccent: '#ffffff', hairStyle: 'parted' },
  { id: 'av_15', label: 'ยุวบรรณารักษ์ชาย', bg: '#94a3b8', bgAccent: '#64748b', skin: '#e8b48a', hair: '#0f172a', shirt: '#b91c1c', shirtAccent: '#f87171', hairStyle: 'spiky' },
  { id: 'av_16', label: 'เจ้าหน้าที่สื่อโสตฯ', bg: '#a3e635', bgAccent: '#84cc16', skin: '#f3c6a5', hair: '#78350f', shirt: '#0ea5e9', shirtAccent: '#38bdf8', accessory: 'beard', hairStyle: 'short' },
  { id: 'av_17', label: 'ผู้ประสานงานกิจกรรม', bg: '#be123c', bgAccent: '#9f1239', skin: '#f5cba7', hair: '#7c2d12', shirt: '#f1f5f9', shirtAccent: '#fb7185', accessory: 'bowtie', hairStyle: 'parted' },
  { id: 'av_18', label: 'บรรณารักษ์เด็กและเยาวชน', bg: '#ec4899', bgAccent: '#db2777', skin: '#fde2c8', hair: '#fde047', shirt: '#be185d', shirtAccent: '#f472b6', hairStyle: 'bob' },
  { id: 'av_19', label: 'บรรณารักษ์หญิง (ฮิญาบเขียวมิ้นต์)', bg: '#10b981', bgAccent: '#059669', skin: '#f5cba7', hair: '#065f46', shirt: '#047857', shirtAccent: '#6ee7b7', accessory: 'hijab', hairStyle: 'long' },
  { id: 'av_20', label: 'เจ้าหน้าที่บริการตอบคำถาม', bg: '#f59e0b', bgAccent: '#d97706', skin: '#f5cba7', hair: '#1e293b', shirt: '#dc2626', shirtAccent: '#3b82f6', accessory: 'headset', hairStyle: 'short' },
  { id: 'av_21', label: 'ยุวบรรณารักษ์หญิง', bg: '#818cf8', bgAccent: '#6366f1', skin: '#fde2c8', hair: '#1e293b', shirt: '#7c3aed', shirtAccent: '#c4b5fd', accessory: 'headset', hairStyle: 'bob' },
  { id: 'av_22', label: 'ผู้ดูแลระบบดิจิทัล', bg: '#4f46e5', bgAccent: '#4338ca', skin: '#f5cba7', hair: '#334155', shirt: '#1e293b', shirtAccent: '#38bdf8', accessory: 'glasses', hairStyle: 'short' },
  { id: 'av_23', label: 'เจ้าหน้าที่ทะเบียนสมาชิก', bg: '#facc15', bgAccent: '#eab308', skin: '#fde2c8', hair: '#1e293b', shirt: '#0284c7', shirtAccent: '#7dd3fc', accessory: 'glasses', hairStyle: 'bun' },
  { id: 'av_24', label: 'บรรณารักษ์วิชาการ', bg: '#0ea5e9', bgAccent: '#0284c7', skin: '#b9835b', hair: '#1e293b', shirt: '#3730a3', shirtAccent: '#facc15', accessory: 'grad_cap', hairStyle: 'short' },
  { id: 'av_25', label: 'บรรณารักษ์หญิง (ฮิญาบกรมท่า)', bg: '#6366f1', bgAccent: '#4338ca', skin: '#f3c6a5', hair: '#1e3a8a', shirt: '#312e81', shirtAccent: '#93c5fd', accessory: 'hijab', hairStyle: 'long' },
  { id: 'av_26', label: 'เจ้าหน้าที่ตรวจสอบคลัง', bg: '#f97316', bgAccent: '#ea580c', skin: '#e8b48a', hair: '#1e293b', shirt: '#7c2d12', shirtAccent: '#fed7aa', accessory: 'hat', hairStyle: 'short' },
  { id: 'av_27', label: 'เจ้าหน้าที่ประชาสัมพันธ์', bg: '#14b8a6', bgAccent: '#0f766e', skin: '#a97142', hair: '#1e293b', shirt: '#b91c1c', shirtAccent: '#ffffff', accessory: 'bowtie', hairStyle: 'bob' },
  { id: 'av_28', label: 'เจ้าหน้าที่งานเอกสาร', bg: '#a855f7', bgAccent: '#9333ea', skin: '#fde2c8', hair: '#e2e8f0', shirt: '#6b21a8', shirtAccent: '#e9d5ff', accessory: 'glasses', hairStyle: 'bun' },
  { id: 'av_29', label: 'บรรณารักษ์หญิง 2', bg: '#f43f5e', bgAccent: '#e11d48', skin: '#f5cba7', hair: '#78350f', shirt: '#0f172a', shirtAccent: '#38bdf8', hairStyle: 'long' },
  { id: 'av_30', label: 'บรรณารักษ์ชาย 2', bg: '#059669', bgAccent: '#047857', skin: '#f3c6a5', hair: '#0f172a', shirt: '#1e293b', shirtAccent: '#34d399', accessory: 'bowtie', hairStyle: 'parted' },
];

const PRESET_MAP = new Map<string, StaffAvatarPreset>(
  STAFF_AVATAR_PRESETS.map((p) => [`preset:${p.id}`, p])
);

const presetSvgCache = new Map<string, string>();

function buildPresetSvgDataUrl(p: StaffAvatarPreset): string {
  const cached = presetSvgCache.get(p.id);
  if (cached) return cached;

  const isHijab = p.accessory === 'hijab';
  const hasBeard = p.accessory === 'beard';
  const hasGlasses = p.accessory === 'glasses';
  const hasGradCap = p.accessory === 'grad_cap';
  const hasHeadset = p.accessory === 'headset';
  const hasBowtie = p.accessory === 'bowtie';
  const hasHat = p.accessory === 'hat';

  const hairBack = isHijab
    ? `<ellipse cx="64" cy="64" rx="34" ry="38" fill="${p.hair}" />`
    : p.hairStyle === 'long'
      ? `<path d="M32 58 C32 28 96 28 96 58 L98 96 L30 96 Z" fill="${p.hair}" />`
      : p.hairStyle === 'bob'
        ? `<path d="M34 58 C34 28 94 28 94 58 L92 84 L36 84 Z" fill="${p.hair}" />`
        : p.hairStyle === 'curly'
          ? `<circle cx="42" cy="46" r="14" fill="${p.hair}"/><circle cx="86" cy="46" r="14" fill="${p.hair}"/><circle cx="64" cy="34" r="16" fill="${p.hair}"/><circle cx="48" cy="36" r="13" fill="${p.hair}"/><circle cx="80" cy="36" r="13" fill="${p.hair}"/>`
          : p.hairStyle === 'bun'
            ? `<circle cx="64" cy="24" r="12" fill="${p.hair}"/><path d="M36 56 C36 30 92 30 92 56 Z" fill="${p.hair}" />`
            : `<path d="M38 54 C38 28 90 28 90 54 Z" fill="${p.hair}" />`;

  const hairFront = isHijab
    ? `<path d="M34 56 C36 28 92 28 94 56 C86 42 42 42 34 56 Z" fill="${p.hair}" />`
    : p.hairStyle === 'spiky'
      ? `<path d="M38 50 L44 30 L56 40 L66 26 L76 40 L86 32 L90 50 C80 42 48 42 38 50 Z" fill="${p.hair}" />`
      : p.hairStyle === 'parted'
        ? `<path d="M38 52 C40 30 88 30 90 52 C78 40 58 46 38 52 Z" fill="${p.hair}" />`
        : `<path d="M39 50 C42 34 86 34 89 50 C78 42 50 42 39 50 Z" fill="${p.hair}" />`;

  const hijabWrap = isHijab
    ? `<path d="M30 78 C38 96 90 96 98 78 L104 128 L24 128 Z" fill="${p.hair}" opacity="0.92"/>`
    : '';

  const beardSvg = hasBeard
    ? `<path d="M43 66 C43 86 85 86 85 66 C80 76 48 76 43 66 Z" fill="${p.hair}" /><path d="M54 71 Q64 68 74 71 Q64 75 54 71 Z" fill="${p.hair}" />`
    : '';

  const glassesSvg = hasGlasses
    ? `<g stroke="#1e293b" stroke-width="2.8" fill="rgba(255,255,255,0.28)"><rect x="44" y="54" width="16" height="12" rx="4"/><rect x="68" y="54" width="16" height="12" rx="4"/><line x1="60" y1="60" x2="68" y2="60"/></g>`
    : '';

  const gradCapSvg = hasGradCap
    ? `<g><polygon points="64,16 98,28 64,40 30,28" fill="#1e293b"/><rect x="46" y="32" width="36" height="9" rx="3" fill="#0f172a"/><line x1="92" y1="30" x2="92" y2="48" stroke="#facc15" stroke-width="2.5"/><circle cx="92" cy="49" r="3.5" fill="#facc15"/></g>`
    : '';

  const hatSvg = hasHat
    ? `<g><ellipse cx="64" cy="36" rx="34" ry="7" fill="#f59e0b"/><path d="M42 35 C44 18 84 18 86 35 Z" fill="#fbbf24"/><rect x="43" y="31" width="42" height="5" rx="2" fill="#dc2626"/></g>`
    : '';

  const headsetSvg = hasHeadset
    ? `<g><path d="M35 58 C35 28 93 28 93 58" fill="none" stroke="#1e293b" stroke-width="4.5" stroke-linecap="round"/><rect x="30" y="52" width="9" height="18" rx="4" fill="#0f172a"/><rect x="89" y="52" width="9" height="18" rx="4" fill="#0f172a"/><path d="M92 68 Q84 78 72 76" fill="none" stroke="#1e293b" stroke-width="2.5" stroke-linecap="round"/><circle cx="71" cy="76" r="2.8" fill="#ef4444"/></g>`
    : '';

  const bowtieSvg = hasBowtie
    ? `<g fill="${p.shirtAccent}"><polygon points="64,95 52,89 52,101"/><polygon points="64,95 76,89 76,101"/><circle cx="64" cy="95" r="3.5" fill="#ffffff"/></g>`
    : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs>
    <clipPath id="c"><circle cx="64" cy="64" r="64"/></clipPath>
  </defs>
  <g clip-path="url(#c)">
    <rect width="128" height="128" fill="${p.bg}"/>
    <circle cx="64" cy="64" r="52" fill="${p.bgAccent}" opacity="0.35"/>
    <path d="M20 128 C22 96 42 88 64 88 C86 88 106 96 108 128 Z" fill="${p.shirt}"/>
    <path d="M48 89 L64 114 L80 89 Z" fill="${p.shirtAccent}"/>
    ${hijabWrap}
    ${hairBack}
    <rect x="54" y="74" width="20" height="18" rx="8" fill="${p.skin}"/>
    ${!isHijab ? `<circle cx="40" cy="62" r="5.5" fill="${p.skin}"/><circle cx="88" cy="62" r="5.5" fill="${p.skin}"/>` : ''}
    <ellipse cx="64" cy="58" rx="23" ry="25" fill="${p.skin}"/>
    <circle cx="54" cy="59" r="3" fill="#1e293b"/>
    <circle cx="74" cy="59" r="3" fill="#1e293b"/>
    <circle cx="48" cy="65" r="3.5" fill="#f43f5e" opacity="0.22"/>
    <circle cx="80" cy="65" r="3.5" fill="#f43f5e" opacity="0.22"/>
    <path d="M56 70 Q64 77 72 70" fill="none" stroke="#7c2d12" stroke-width="2.6" stroke-linecap="round"/>
    ${beardSvg}
    ${hairFront}
    ${glassesSvg}
    ${headsetSvg}
    ${gradCapSvg}
    ${hatSvg}
    ${bowtieSvg}
  </g>
</svg>`;

  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  presetSvgCache.set(p.id, dataUrl);
  return dataUrl;
}

export function getPresetAvatarUrl(presetId: string): string {
  const key = presetId.startsWith('preset:') ? presetId : `preset:${presetId}`;
  const found = PRESET_MAP.get(key) || STAFF_AVATAR_PRESETS[0];
  return buildPresetSvgDataUrl(found);
}

/**
 * Safely resolves an avatar identifier or image URL for rendering in <img src=...>.
 * Rejects javascript:, untrusted data:image/svg+xml, or malformed URLs.
 */
export function resolveStaffAvatarSrc(avatarUrl?: string | null): string | null {
  const raw = String(avatarUrl || '').trim();
  if (!raw) return null;

  if (raw.startsWith('preset:')) {
    const preset = PRESET_MAP.get(raw);
    return preset ? buildPresetSvgDataUrl(preset) : null;
  }

  // Allow safe raster data URLs (PNG / JPEG / WebP only — never untrusted SVG)
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(raw)) {
    return raw;
  }

  // Allow HTTPS image URLs only
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }

  return null;
}
