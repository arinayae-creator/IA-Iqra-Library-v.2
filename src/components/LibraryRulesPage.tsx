import React from 'react';
import {
  AlertCircle,
  BookOpen,
  Clock,
  Mail,
  MapPin,
  Monitor,
  Phone,
  Search,
  ShieldCheck,
  UserCheck
} from 'lucide-react';
import { COMPUTER_RULES } from './ComputerSignInWorkspace';

interface LibraryRulesPageProps {
  librarySettings: {
    libraryNameTh?: string;
    libraryNameEn?: string;
    institutionName?: string;
    headerLogoUrl?: string;
    openTimeWeekday?: string;
    openTimeWeekend?: string;
    phone?: string;
    email?: string;
    address?: string;
  };
  bannerLogoUrl?: string;
  resolvedAccent: string;
  uiLang: 'th' | 'en';
  onNavigateOpac: () => void;
  onNavigateComputer?: () => void;
  onNavigateAttendance?: () => void;
}

const GENERAL_RULES = [
  'กรุณาลงทะเบียน / สแกนบัตรสมาชิกเพื่อบันทึกสถิติการเข้าใช้บริการทุกครั้งก่อนเข้าพื้นที่ห้องสมุด',
  'โปรดแต่งกายสุภาพเรียบร้อย และรักษาความสงบ ไม่ส่งเสียงดังหรือวิ่งเล่นภายในห้องสมุดเพื่อไม่ให้รบกวนผู้อื่น',
  'ห้ามนำอาหาร เครื่องดื่ม หรือขนมขบเคี้ยวเข้ามาในพื้นที่ให้บริการอ่านหนังสือและโซนคอมพิวเตอร์',
  'วางกระเป๋าหรือสัมภาระขนาดใหญ่ไว้ในจุดที่จัดเตรียมไว้ และดูแลทรัพย์สินมีค่าของตนเองอย่างรอบคอบ',
  'เมื่ออ่านหนังสือหรือวารสารเสร็จแล้ว กรุณาวางไว้บนรถเข็นหรือจุดพักหนังสือที่กำหนด เพื่อให้เจ้าหน้าที่จัดเก็บขึ้นชั้นให้ถูกต้อง',
  'ช่วยกันดูแลรักษาทรัพยากรสารสนเทศ โต๊ะ เก้าอี้ และอุปกรณ์ภายในห้องสมุดให้อยู่ในสภาพเรียบร้อย ไม่ขีดเขียน ฉีกขาด หรือทำลาย'
];

const CIRCULATION_RULES = [
  {
    title: 'การยืมหนังสือและสื่อการเรียนรู้',
    detail: 'สมาชิกต้องแสดงบัตรประจำตัวนักเรียน/บุคลากร หรือแจ้งรหัสสมาชิกต่อเจ้าหน้าที่บรรณารักษ์ทุกครั้ง และไม่สามารถใช้บัตรของผู้อื่นยืมแทนได้'
  },
  {
    title: 'ระยะเวลาการยืมและการยืมต่อ (Renewal)',
    detail: 'สามารถยืมและยืมต่อได้ตามสิทธิ์ของแต่ละประเภทสมาชิกและประเภททรัพยากร โดยสามารถตรวจสอบกำหนดส่งคืนและกดยืมต่อออนไลน์ได้ผ่านเมนู "ห้องสมุดของฉัน"'
  },
  {
    title: 'การส่งคืนเกินกำหนดและค่าปรับ',
    detail: 'หากส่งคืนหนังสือเกินกำหนดวันส่งคืน จะมีอัตราค่าปรับตามระเบียบห้องสมุด (เช่น 1 บาทต่อเล่มต่อวัน) และค่าปรับจะคำนวณต่อเนื่องจนกว่าจะนำหนังสือมาส่งคืนเรียบร้อย'
  },
  {
    title: 'กรณีหนังสือชำรุดหรือสูญหาย',
    detail: 'หากทำหนังสือสูญหายหรือชำรุดจนไม่สามารถซ่อมแซมได้ ผู้ยืมต้องแจ้งเจ้าหน้าที่ห้องสมุดทันทีเพื่อดำเนินการจัดซื้อเล่มใหม่ทดแทนหรือชำระค่าชดใช้พร้อมค่าดำเนินการตามระเบียบ'
  }
];

export const LibraryRulesPage: React.FC<LibraryRulesPageProps> = ({
  librarySettings,
  bannerLogoUrl,
  resolvedAccent,
  uiLang,
  onNavigateOpac,
  onNavigateComputer,
  onNavigateAttendance
}) => {
  const isEn = uiLang === 'en';
  const logoSrc = librarySettings.headerLogoUrl || bannerLogoUrl || '/pwa-192x192.png';
  const libraryName = librarySettings.libraryNameTh || 'ห้องสมุด IAB IQRA LIBRARY';
  const institutionName = librarySettings.institutionName || 'โรงเรียนอิบนุอัฟฟานบูรณวิทย์';
  const weekdayHours = librarySettings.openTimeWeekday || 'จันทร์ - ศุกร์ เวลา 07:30 - 16:30 น.';
  const weekendHours = librarySettings.openTimeWeekend || 'ปิดให้บริการวันเสาร์ - อาทิตย์ และวันหยุดนักขัตฤกษ์';

  return (
    <div className="space-y-6">
      {/* Header Banner Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div
          className="px-6 py-7 sm:px-8 text-white"
          style={{
            background: `linear-gradient(135deg, ${resolvedAccent} 0%, #1d4ed8 100%)`
          }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-white p-2 shadow-sm shrink-0 flex items-center justify-center">
                <img
                  src={logoSrc}
                  alt={libraryName}
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-semibold uppercase tracking-wider text-white/85">
                  {isEn ? 'Library Service Regulations' : 'ระเบียบและข้อปฏิบัติการเข้าใช้บริการ'}
                </div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                  {isEn ? 'Library Rules & Regulations' : 'ระเบียบการใช้ห้องสมุด'}
                </h1>
                <p className="text-xs sm:text-sm text-white/90">
                  {libraryName} · {institutionName}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onNavigateOpac}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white text-slate-900 hover:bg-slate-100 text-xs font-bold transition cursor-pointer shadow-xs"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{isEn ? 'Search OPAC' : 'สืบค้นทรัพยากร (OPAC)'}</span>
              </button>
              {onNavigateAttendance && (
                <button
                  type="button"
                  onClick={onNavigateAttendance}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 text-xs font-bold transition cursor-pointer"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Library Check-In' : 'บันทึกสถิติการเข้าใช้'}</span>
                </button>
              )}
              {onNavigateComputer && (
                <button
                  type="button"
                  onClick={onNavigateComputer}
                  className="hidden md:inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 text-xs font-bold transition cursor-pointer"
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>{isEn ? 'PC Sign-In' : 'ลงชื่อใช้คอมพิวเตอร์'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Opening Hours & Contact Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-100 dark:divide-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
          <div className="p-4 sm:px-6 flex items-start gap-3">
            <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <div className="font-bold text-slate-800 dark:text-slate-100">เวลาเปิดให้บริการ</div>
              <div className="text-slate-600 dark:text-slate-300">{weekdayHours}</div>
              <div className="text-slate-500 dark:text-slate-400">{weekendHours}</div>
            </div>
          </div>
          <div className="p-4 sm:px-6 flex items-start gap-3">
            <MapPin className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <div className="font-bold text-slate-800 dark:text-slate-100">สถานที่ตั้ง</div>
              <div className="text-slate-600 dark:text-slate-300">
                {librarySettings.address || `${libraryName} ${institutionName}`}
              </div>
            </div>
          </div>
          <div className="p-4 sm:px-6 flex items-start gap-3">
            <Phone className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <div className="font-bold text-slate-800 dark:text-slate-100">ติดต่อสอบถามบรรณารักษ์</div>
              {librarySettings.phone && (
                <div className="text-slate-600 dark:text-slate-300">โทร: {librarySettings.phone}</div>
              )}
              {librarySettings.email && (
                <div className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Mail className="w-3 h-3" />
                  <span>{librarySettings.email}</span>
                </div>
              )}
              {!librarySettings.phone && !librarySettings.email && (
                <div className="text-slate-500 dark:text-slate-400">ติดต่อเคาน์เตอร์บริการยืม-คืนห้องสมุด</div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Regulation Sections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Section 1: General Library Rules */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
            <span className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                1. มารยาทและระเบียบทั่วไปในการเข้าใช้ห้องสมุด
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ข้อปฏิบัติสำหรับนักเรียน ครู บุคลากร และผู้มาติดต่อทุกท่าน
              </p>
            </div>
          </div>

          <ol className="space-y-3">
            {GENERAL_RULES.map((rule, idx) => (
              <li key={idx} className="flex items-start gap-3 text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                  {idx + 1}
                </span>
                <span>{rule}</span>
              </li>
            ))}
          </ol>
        </section>

        {/* Section 2: Borrowing, Returning & Fines */}
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
            <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                2. ระเบียบการยืม-คืน การยืมต่อ และค่าปรับ
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                หลักเกณฑ์การให้บริการยืมทรัพยากรสารสนเทศและสื่อดิจิทัล
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {CIRCULATION_RULES.map((item, idx) => (
              <div
                key={idx}
                className="rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-1"
              >
                <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                  {idx + 1}. {item.title}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {item.detail}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Section 3: Computer & Search Area Rules */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Monitor className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                3. ระเบียบการใช้คอมพิวเตอร์และอินเทอร์เน็ต (Search Area)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ข้อปฏิบัติสำหรับผู้เข้าใช้งานเครื่องคอมพิวเตอร์สืบค้นภายในห้องสมุด
              </p>
            </div>
          </div>

          {onNavigateComputer && (
            <button
              type="button"
              onClick={onNavigateComputer}
              className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition cursor-pointer"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>ไปยังหน้าลงชื่อใช้คอมพิวเตอร์</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {COMPUTER_RULES.map((rule, idx) => (
            <div
              key={idx}
              className="flex items-start gap-2.5 rounded-xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3 text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed"
            >
              <span className="w-5 h-5 rounded-md bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 font-bold text-[11px] flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                {idx + 1}
              </span>
              <span>{rule}</span>
            </div>
          ))}
        </div>

        <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <span>
            หากพบปัญหาการใช้งานทรัพยากร ห้องสมุดออนไลน์ หรือเครื่องคอมพิวเตอร์ชำรุด กรุณาแจ้งเจ้าหน้าที่บรรณารักษ์เพื่อดำเนินการแก้ไขทันที
          </span>
        </div>
      </section>
    </div>
  );
};
