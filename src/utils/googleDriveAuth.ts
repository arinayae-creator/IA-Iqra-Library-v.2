import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const GOOGLE_DRIVE_EBOOK_FOLDER_ID = '13v6q4MVwQrV9httopfmQkIBDxWA9bBan';
export const GOOGLE_DRIVE_EBOOK_FOLDER_URL =
  'https://drive.google.com/drive/folders/13v6q4MVwQrV9httopfmQkIBDxWA9bBan?usp=sharing';

export const GOOGLE_DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive'];

let cachedAuth: ReturnType<typeof getAuth> | null = null;
let cachedProvider: GoogleAuthProvider | null = null;

function getDriveAuth(): ReturnType<typeof getAuth> | null {
  if (cachedAuth) return cachedAuth;
  try {
    const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    cachedAuth = getAuth(app);
    return cachedAuth;
  } catch (err) {
    console.warn('Google Drive auth initialization skipped:', err);
    return null;
  }
}

function getDriveProvider(): GoogleAuthProvider {
  if (!cachedProvider) {
    cachedProvider = new GoogleAuthProvider();
    for (const scope of GOOGLE_DRIVE_SCOPES) {
      cachedProvider.addScope(scope);
    }
  }
  return cachedProvider;
}

// Keep Google OAuth access token strictly in JS memory (never in localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedUser: User | null = null;

export const initGoogleDriveAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  const auth = getDriveAuth();
  if (!auth) {
    if (onAuthFailure) onAuthFailure();
    return () => {};
  }
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      cachedUser = user;
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedUser = null;
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const signInGoogleDrive = async (): Promise<{ user: User; accessToken: string }> => {
  const auth = getDriveAuth();
  if (!auth) {
    throw new Error('เบราว์เซอร์นี้ไม่รองรับการเชื่อมต่อ Google Drive ในโหมดพรีวิว');
  }
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, getDriveProvider());
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('ไม่สามารถรับสิทธิ์เชื่อมต่อ Google Drive ได้ กรุณาลองเข้าสู่ระบบอีกครั้ง');
    }
    cachedAccessToken = credential.accessToken;
    cachedUser = result.user;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getGoogleDriveAccessToken = (): string | null => cachedAccessToken;
export const getGoogleDriveUser = (): User | null => cachedUser;

export const signOutGoogleDrive = async (): Promise<void> => {
  const auth = getDriveAuth();
  if (auth) {
    await auth.signOut();
  }
  cachedAccessToken = null;
  cachedUser = null;
};

export interface DriveUploadResult {
  driveFileId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  folderId: string;
}

const ALLOWED_EBOOK_EXTENSIONS = new Set([
  '.pdf',
  '.epub',
  '.txt',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

export function validateEbookUploadFile(file: File): string | null {
  if (!file) return 'กรุณาเลือกไฟล์ E-book';
  const maxBytes = 40 * 1024 * 1024; // 40 MB
  if (file.size <= 0) return 'ไฟล์ที่เลือกไม่มีข้อมูล';
  if (file.size > maxBytes) return 'ขนาดไฟล์ต้องไม่เกิน 40 MB';
  const lower = file.name.toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lower.slice(dotIdx) : '';
  if (!ALLOWED_EBOOK_EXTENSIONS.has(ext)) {
    return 'รองรับเฉพาะไฟล์ .pdf, .epub, .txt, .png, .jpg, .webp เท่านั้น';
  }
  return null;
}

/**
 * Uploads an E-book file directly into the designated library Google Drive folder.
 * Uses resumable upload via XHR for reliable large-PDF uploads & live progress reporting.
 */
export async function uploadEbookToGoogleDrive(
  file: File,
  onProgress?: (percent: number) => void
): Promise<DriveUploadResult> {
  const token = cachedAccessToken;
  if (!token) {
    throw new Error('NEED_GOOGLE_AUTH');
  }

  const validationError = validateEbookUploadFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const mimeType =
    file.type ||
    (file.name.toLowerCase().endsWith('.pdf')
      ? 'application/pdf'
      : file.name.toLowerCase().endsWith('.epub')
        ? 'application/epub+zip'
        : 'application/octet-stream');

  // Step 1: Initiate resumable upload session into the target Google Drive folder
  const initRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,mimeType,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(file.size),
      },
      body: JSON.stringify({
        name: file.name,
        mimeType,
        parents: [GOOGLE_DRIVE_EBOOK_FOLDER_ID],
      }),
    }
  );

  if (initRes.status === 401 || initRes.status === 403) {
    cachedAccessToken = null;
    throw new Error('สิทธิ์เชื่อมต่อ Google Drive หมดอายุหรือไม่เพียงพอ กรุณาเข้าสู่ระบบด้วย Google ใหม่อีกครั้ง');
  }

  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => '');
    throw new Error(`ไม่สามารถเริ่มอัปโหลดไฟล์ไปยัง Google Drive ได้ (${initRes.status}): ${errText.slice(0, 180)}`);
  }

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Google Drive ไม่ได้ส่งปลายทางสำหรับอัปโหลดไฟล์กลับมา');
  }

  // Step 2: Upload binary file content with progress callback
  const uploaded = await new Promise<any>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText || '{}'));
        } catch {
          reject(new Error('ไม่สามารถอ่านผลลัพธ์จาก Google Drive ได้'));
        }
      } else {
        reject(new Error(`อัปโหลดไฟล์ไปยัง Google Drive ไม่สำเร็จ (HTTP ${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('เกิดข้อผิดพลาดเครือข่ายระหว่างอัปโหลดไฟล์ไปยัง Google Drive'));
    xhr.send(file);
  });

  if (!uploaded?.id) {
    throw new Error('Google Drive ไม่ได้ส่งรหัสไฟล์กลับมาหลังอัปโหลด');
  }

  if (onProgress) onProgress(100);

  return {
    driveFileId: String(uploaded.id),
    fileName: String(uploaded.name || file.name),
    mimeType: String(uploaded.mimeType || mimeType),
    fileSize: Number(uploaded.size || file.size),
    folderId: GOOGLE_DRIVE_EBOOK_FOLDER_ID,
  };
}

/**
 * Deletes an E-book file from Google Drive.
 * Callers MUST obtain explicit user confirmation via a confirmation dialog before invoking this function.
 */
export async function deleteEbookFromGoogleDrive(driveFileId: string): Promise<void> {
  const token = cachedAccessToken;
  if (!token) {
    throw new Error('NEED_GOOGLE_AUTH');
  }
  const cleanId = String(driveFileId || '').trim();
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(cleanId)) {
    throw new Error('รหัสไฟล์ Google Drive ไม่ถูกต้อง');
  }
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?supportsAllDrives=true`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok && res.status !== 404) {
    throw new Error(`ไม่สามารถลบไฟล์เดิมจาก Google Drive ได้ (HTTP ${res.status})`);
  }
}
