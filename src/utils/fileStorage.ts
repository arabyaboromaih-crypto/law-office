/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface UploadTask {
  id: string;
  file: File;
  compressedFile?: File;
  progress: number;
  status: 'waiting' | 'compressing' | 'uploading' | 'completed' | 'failed' | 'cancelled';
  error?: string;
  downloadURL?: string;
  abort?: () => void;
  retry?: () => void;
}

/**
 * Saves a file (Blob or File) into a permanent IndexedDB database.
 */
export function saveFileToIndexedDB(fileId: string, fileBlob: Blob): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const dbRequest = indexedDB.open('PdfViewerDBV2', 1);
      dbRequest.onupgradeneeded = (e: any) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('pdfBlobs')) {
          db.createObjectStore('pdfBlobs');
        }
      };
      dbRequest.onsuccess = (e: any) => {
        const db = e.target.result;
        try {
          const tx = db.transaction('pdfBlobs', 'readwrite');
          const store = tx.objectStore('pdfBlobs');
          const storeRequest = store.put(fileBlob, fileId);
          storeRequest.onsuccess = () => {
            resolve();
          };
          storeRequest.onerror = (err) => {
            console.error('IndexedDB store put error:', err);
            reject(err);
          };
        } catch (err) {
          console.error('Failed to write transaction to IndexedDB:', err);
          reject(err);
        }
      };
      dbRequest.onerror = (err) => {
        console.error('IndexedDB connection error:', err);
        reject(err);
      };
    } catch (err) {
      console.error('IndexedDB wrapper error:', err);
      reject(err);
    }
  });
}

/**
 * Retrieves a permanently stored file (Blob) from IndexedDB by its unique ID.
 */
export function getFileFromIndexedDB(fileId: string): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      const dbRequest = indexedDB.open('PdfViewerDBV2', 1);
      dbRequest.onupgradeneeded = (e: any) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('pdfBlobs')) {
          db.createObjectStore('pdfBlobs');
        }
      };
      dbRequest.onsuccess = (e: any) => {
        const db = e.target.result;
        try {
          const tx = db.transaction('pdfBlobs', 'readonly');
          const store = tx.objectStore('pdfBlobs');
          const getRequest = store.get(fileId);
          getRequest.onsuccess = () => {
            resolve(getRequest.result || null);
          };
          getRequest.onerror = () => {
            resolve(null);
          };
        } catch (err) {
          console.error('Failed to read transaction from IndexedDB:', err);
          resolve(null);
        }
      };
      dbRequest.onerror = () => {
        resolve(null);
      };
    } catch (err) {
      console.error('IndexedDB open error:', err);
      resolve(null);
    }
  });
}

/**
 * Deletes a locally cached file (Blob) from IndexedDB by its unique ID.
 */
export function deleteFileFromIndexedDB(fileId: string): Promise<void> {
  return new Promise((resolve) => {
    if (!fileId) {
      resolve();
      return;
    }
    try {
      const dbRequest = indexedDB.open('PdfViewerDBV2', 1);
      dbRequest.onupgradeneeded = (e: any) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('pdfBlobs')) {
          db.createObjectStore('pdfBlobs');
        }
      };
      dbRequest.onsuccess = (e: any) => {
        const db = e.target.result;
        try {
          const tx = db.transaction('pdfBlobs', 'readwrite');
          const store = tx.objectStore('pdfBlobs');
          const delRequest = store.delete(fileId);
          delRequest.onsuccess = () => resolve();
          delRequest.onerror = () => resolve();
        } catch {
          resolve();
        }
      };
      dbRequest.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Deletes a stored file from Cloudflare R2 via /api/delete without throwing on offline/local URLs.
 */
export async function deleteStoredR2File(params: {
  key?: string;
  url?: string;
}): Promise<{ deleted: boolean; skipped?: boolean; warning?: string }> {
  const rawCandidate = String(params.key || params.url || '').trim();
  if (!rawCandidate || rawCandidate === '#' || rawCandidate.startsWith('blob:') || rawCandidate.startsWith('data:')) {
    return { deleted: true, skipped: true };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      deleted: false,
      warning: 'الجهاز غير متصل بالإنترنت؛ تم حذف ارتباط المستند من السجل فقط.'
    };
  }

  try {
    const response = await fetch('/api/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key: params.key || '',
        url: params.url || ''
      })
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      return {
        deleted: false,
        warning: text || `تعذر حذف الملف من وحدة التخزين السحابية (HTTP ${response.status}).`
      };
    }

    const result = await response.json().catch(() => ({}));
    return {
      deleted: Boolean(result?.deleted || result?.skipped),
      skipped: Boolean(result?.skipped),
      warning: result?.reason
    };
  } catch (err: any) {
    return {
      deleted: false,
      warning: err?.message || 'تعذر الاتصال بخادم التخزين السحابي أثناء حذف الملف.'
    };
  }
}

/**
 * Compresses an image client-side before uploading, maintaining high quality but reducing size.
 */
export function compressImage(file: File, maxW = 2048, maxH = 2048, quality = 0.85): Promise<File> {
  return new Promise((resolve) => {
    const fileType = file?.type || '';
    if (!fileType.startsWith('image/') || fileType.includes('svg')) {
      // Non-images or SVGs are not compressed
      return resolve(file);
    }
    
    const reader = new FileReader();
    reader.onload = (e: any) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        
        // Calculate dimensions within limits while maintaining aspect ratio
        if (width > maxW || height > maxH) {
          if (width > height) {
            height = Math.round((height * maxW) / width);
            width = maxW;
          } else {
            width = Math.round((width * maxH) / height);
            height = maxH;
          }
        }
        
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return resolve(file); // fallback to original
        }
        
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => {
          if (!blob) {
            return resolve(file);
          }
          const compressedFile = new File([blob], file.name, {
            type: file.type || 'image/jpeg',
            lastModified: Date.now()
          });
          // Only return compressed if it's actually smaller!
          if (compressedFile.size < file.size) {
            console.log(`[Image Compressor]: Compressed "${file.name}" from ${(file.size/1024/1024).toFixed(2)}MB to ${(compressedFile.size/1024/1024).toFixed(2)}MB`);
            resolve(compressedFile);
          } else {
            resolve(file);
          }
        }, file.type || 'image/jpeg', quality);
      };
      img.onerror = () => resolve(file);
      img.src = e.target.result;
    };
    reader.onerror = () => resolve(file);
    reader.readAsDataURL(file);
  });
}

/**
 * Validates a file's size (max 50MB) and format.
 */
export function validateFile(file: File, allowedTypes: string[] = []): { valid: boolean; error?: string } {
  const maxSizeBytes = 50 * 1024 * 1024; // 50MB limit
  if (file.size > maxSizeBytes) {
    return { valid: false, error: 'الملف كبير جداً. الحد الأقصى لحجم الملف هو 50 ميجابايت.' };
  }
  
  if (allowedTypes.length > 0) {
    const fileExt = '.' + file.name.split('.').pop()?.toLowerCase();
    const fileMime = file.type?.toLowerCase();
    
    const isAllowed = allowedTypes.some(type => {
      const cleanType = type.toLowerCase();
      if (cleanType.startsWith('.')) {
        return fileExt === cleanType;
      }
      if (cleanType.endsWith('/*')) {
        const prefix = cleanType.slice(0, -2);
        return fileMime?.startsWith(prefix);
      }
      return fileMime === cleanType;
    });
    
    if (!isAllowed) {
      return { valid: false, error: `صيغة الملف غير مدعومة. الصيغ المسموح بها: ${allowedTypes.join(', ')}` };
    }
  }
  
  return { valid: true };
}

/**
 * Uploads a file to Cloudflare R2 storage by fetching a presigned URL from our backend
 * and uploading the file directly from the browser. Supports upload progress.
 */
export function uploadToR2WithProgress(
  file: File,
  onProgress: (progress: number) => void,
  onStatusChange: (status: UploadTask['status'], error?: string) => void
): { promise: Promise<string>; abort: () => void } {
  let xhr: XMLHttpRequest | null = null;
  let aborted = false;

  const abort = () => {
    aborted = true;
    if (xhr) {
      xhr.abort();
    }
    onStatusChange('cancelled');
  };

  const promise = new Promise<string>(async (resolve, reject) => {
    try {
      // Step 1: Compress if image
      onStatusChange('compressing');
      let fileToUpload = file;
      const fileType = file?.type || '';
      if (fileType.startsWith('image/') && !fileType.includes('svg')) {
        try {
          fileToUpload = await compressImage(file);
        } catch (err) {
          console.warn('[Compressor Warning]: Compression failed, uploading original', err);
        }
      }

      if (aborted) {
        reject(new Error('cancelled'));
        return;
      }

      onStatusChange('uploading');
      
      const contentType = fileToUpload.type || "application/octet-stream";
      console.log(`[XHR R2 Upload]: Fetching presigned URL for "${fileToUpload.name}"...`);
      const presignResponse = await fetch(`/api/presign?filename=${encodeURIComponent(fileToUpload.name)}&contentType=${encodeURIComponent(contentType)}`);

      if (!presignResponse.ok) {
        const errorText = await presignResponse.text();
        throw new Error(errorText || "فشل الحصول على رابط الرفع الموقع.");
      }

      if (aborted) {
        reject(new Error('cancelled'));
        return;
      }

      const { uploadUrl, downloadURL } = await presignResponse.json();

      if (!uploadUrl || !downloadURL) {
        throw new Error("لم يتم استلام روابط الرفع والتحميل من السيرفر.");
      }

      // Step 2: Perform upload via XMLHttpRequest to track progress
      xhr = new XMLHttpRequest();
      xhr.open("PUT", uploadUrl, true);
      xhr.setRequestHeader("Content-Type", contentType);

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const percentComplete = Math.round((event.loaded / event.total) * 100);
          onProgress(percentComplete);
        }
      };

      xhr.onload = () => {
        if (xhr && xhr.status >= 200 && xhr.status < 300) {
          console.log(`[XHR R2 Upload Success]: ${downloadURL}`);
          onStatusChange('completed');
          resolve(downloadURL);
        } else {
          const errMsg = xhr ? `XHR failed with status ${xhr.status}` : 'Upload failed';
          onStatusChange('failed', errMsg);
          reject(new Error(errMsg));
        }
      };

      xhr.onerror = () => {
        onStatusChange('failed', 'خطأ في الاتصال بالسيرفر أثناء الرفع');
        reject(new Error('Network error during upload'));
      };

      xhr.onabort = () => {
        onStatusChange('cancelled');
        reject(new Error('cancelled'));
      };

      xhr.send(fileToUpload);
    } catch (error: any) {
      if (aborted) {
        reject(new Error('cancelled'));
      } else {
        onStatusChange('failed', error.message || String(error));
        reject(error);
      }
    }
  });

  return { promise, abort };
}

/**
 * Uploads a file to Cloudflare R2 storage.
 * Uses presigned URL with automatic server proxy fallback for 100% reliable uploads.
 */
export async function uploadToR2(file: File): Promise<string> {
  console.log(`[R2 Upload Helper]: Requesting presigned URL for "${file.name}"...`);
  
  const contentType = file.type || "application/octet-stream";
  try {
    const presignResponse = await fetch(`/api/presign?filename=${encodeURIComponent(file.name)}&contentType=${encodeURIComponent(contentType)}`);

    if (presignResponse.ok) {
      const { uploadUrl, downloadURL } = await presignResponse.json();
      if (uploadUrl && downloadURL) {
        console.log(`[R2 Upload Helper]: Uploading file directly to Cloudflare R2...`);
        const uploadResponse = await fetch(uploadUrl, {
          method: "PUT",
          headers: {
            "Content-Type": contentType,
          },
          body: file,
        });

        if (uploadResponse.ok) {
          console.log(`[R2 Upload Helper Success via Presign]: ${downloadURL}`);
          return downloadURL;
        }
      }
    }
  } catch (err) {
    console.warn(`[R2 Upload]: Direct presigned upload failed or blocked, falling back to server upload proxy:`, err);
  }

  // Fallback to server proxy /api/upload
  console.log(`[R2 Upload Helper]: Uploading via server proxy /api/upload...`);
  const formData = new FormData();
  formData.append("file", file);
  const serverResponse = await fetch("/api/upload", {
    method: "POST",
    body: formData,
  });

  if (!serverResponse.ok) {
    const errorText = await serverResponse.text();
    throw new Error(`فشل رفع الملف إلى التخزين السحابي R2: ${errorText || serverResponse.statusText}`);
  }

  const result = await serverResponse.json();
  const downloadURL = result.downloadURL || result.url;
  if (!downloadURL) {
    throw new Error("لم يتم استلام رابط التخزين السحابي من السيرفر.");
  }
  console.log(`[R2 Upload Helper Success via Proxy]: ${downloadURL}`);
  return downloadURL;
}

// Export uploadToVercelBlob as an alias for full backward compatibility
export const uploadToVercelBlob = uploadToR2;

/**
 * Returns a proxied URL for files hosted on Cloudflare R2, Firebase Storage, Vercel Blob, etc.
 * to ensure they are accessible without ISP blocks or CORS/access restrictions.
 */
export function getProxiedUrl(fileUrl: string | undefined): string {
  if (!fileUrl || fileUrl === '#' || fileUrl.trim() === '') return '';
  const trimmed = fileUrl.trim();
  // If it's already a proxied URL, return directly
  if (trimmed.startsWith('/api/proxy?url=')) return trimmed;
  // Route HTTP/HTTPS cloud URLs or relative R2 bucket keys directly through the server proxy
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('uploads/') ||
    trimmed.startsWith('/uploads/')
  ) {
    return `/api/proxy?url=${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}

/**
 * Triggers a real native file download for any CaseFile across devices and browsers.
 * Resolves IndexedDB, Blob URLs, or Cloudflare R2 / Server Proxy files, ensuring
 * that the file is downloaded to the user's device with the exact original filename.
 */
export async function downloadFile(file: {
  id?: string;
  name: string;
  fileUrl?: string;
  downloadURL?: string;
  storagePath?: string;
}): Promise<void> {
  const fileName = file.name || 'مستند';

  // 1. Try local IndexedDB first for fast local download
  if (file.id) {
    try {
      const dbBlob = await getFileFromIndexedDB(file.id);
      if (dbBlob) {
        const blobUrl = URL.createObjectURL(dbBlob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
        return;
      }
    } catch (e) {
      console.warn('[downloadFile] IndexedDB check warning:', e);
    }
  }

  // 2. Fetch the file via proxy or URL to get the Blob (works seamlessly across devices!)
  const rawUrl = file.downloadURL || file.fileUrl || file.storagePath;
  if (rawUrl && rawUrl !== '#') {
    if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) {
      const a = document.createElement('a');
      a.href = rawUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }

    try {
      const targetUrl = getProxiedUrl(rawUrl);
      const downloadEndpoint = targetUrl.includes('?') 
        ? `${targetUrl}&download=1&filename=${encodeURIComponent(fileName)}` 
        : `${targetUrl}?download=1&filename=${encodeURIComponent(fileName)}`;

      const response = await fetch(downloadEndpoint);
      if (response.ok) {
        const blob = await response.blob();
        if (file.id) {
          try {
            await saveFileToIndexedDB(file.id, blob);
          } catch (_) {}
        }
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
        return;
      }
      throw new Error(`فشل تنزيل الملف من التخزين السحابي (HTTP ${response.status}).`);
    } catch (fetchErr: any) {
      console.warn('[downloadFile] Fetch error, falling back to direct target:', fetchErr);
    }

    // 3. Fallback to direct navigation / link
    const fallbackTarget = getProxiedUrl(rawUrl);
    const downloadEndpoint = fallbackTarget.includes('?') 
      ? `${fallbackTarget}&download=1&filename=${encodeURIComponent(fileName)}` 
      : `${fallbackTarget}?download=1&filename=${encodeURIComponent(fileName)}`;
    const a = document.createElement('a');
    a.href = downloadEndpoint;
    a.download = fileName;
    a.target = '_blank';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return;
  }

  // 4. Fallback for placeholder legal documents
  const docContent = `مؤسسة رميح للمحاماة والاستشارات القانونية\nمستند قضائي: ${fileName}\nتم التوثيق إلكترونياً.`;
  const textBlob = new Blob([docContent], { type: 'text/plain;charset=utf-8' });
  const textUrl = URL.createObjectURL(textBlob);
  const a = document.createElement('a');
  a.href = textUrl;
  a.download = `${fileName}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(textUrl), 1500);
}

export const REQUEST_NOTICE_ALLOWED_EXTENSIONS = [
  '.pdf',
  '.doc',
  '.docx',
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.bmp'
];

export function detectRequestNoticeAttachmentType(
  fileName: string,
  mimeType?: string
): 'pdf' | 'word' | 'image' | null {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const mime = (mimeType || '').toLowerCase();

  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (
    ext === 'doc' ||
    ext === 'docx' ||
    mime === 'application/msword' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'word';
  }
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext) || mime.startsWith('image/')) {
    return 'image';
  }
  return null;
}

export function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface R2VerifyResult {
  exists: boolean;
  accessible: boolean;
  key: string;
  downloadURL?: string;
  contentType?: string;
  contentLength?: number;
  isMultipartCorrupted?: boolean;
  isEmptyObject?: boolean;
  statusCode?: number;
  errorCode?: string;
  reason?: string;
}

/**
 * Verifies a stored R2 attachment via /api/verify (HeadObjectCommand) with a safe HEAD /api/proxy fallback.
 * Never throws; returns structured diagnostics so the UI can show graceful fallback and re-upload actions.
 */
export async function verifyStoredR2File(params: {
  key?: string;
  url?: string;
  filename?: string;
}): Promise<R2VerifyResult> {
  const targetUrl = String(params.url || '').trim();
  const targetKey = String(params.key || '').trim();

  if (!targetKey && !targetUrl) {
    return {
      exists: false,
      accessible: false,
      key: '',
      errorCode: 'MISSING_REFERENCE',
      reason: 'لا يوجد رابط أو مسار تخزين محفوظ لهذا المستند.'
    };
  }

  try {
    const verifyRes = await fetch('/api/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: targetKey, url: targetUrl })
    });

    if (verifyRes.ok) {
      const data = (await verifyRes.json()) as R2VerifyResult;
      if (!data.accessible) {
        console.warn('[R2 Verify Warning]:', {
          filename: params.filename,
          key: data.key || targetKey,
          statusCode: data.statusCode,
          errorCode: data.errorCode,
          reason: data.reason
        });
      }
      return data;
    }
  } catch (verifyErr) {
    console.warn('[R2 Verify API Fallback]: /api/verify unreachable, falling back to HEAD /api/proxy:', verifyErr);
  }

  const proxyTarget = getProxiedUrl(targetUrl || targetKey);
  if (!proxyTarget) {
    return {
      exists: false,
      accessible: false,
      key: targetKey,
      errorCode: 'INVALID_URL',
      reason: 'رابط المستند غير صالح.'
    };
  }

  try {
    const headUrl = `${proxyTarget}${proxyTarget.includes('?') ? '&' : '?'}filename=${encodeURIComponent(
      params.filename || 'document'
    )}`;
    const headRes = await fetch(headUrl, { method: 'HEAD' });
    if (headRes.ok) {
      return {
        exists: true,
        accessible: true,
        key: targetKey,
        downloadURL: targetUrl,
        contentType: headRes.headers.get('content-type') || undefined,
        statusCode: headRes.status
      };
    }
    const reason =
      headRes.status === 404
        ? 'الملف غير موجود في التخزين السحابي Cloudflare R2.'
        : headRes.status === 403
        ? 'تعذر الوصول للملف بسبب صلاحيات التخزين السحابي.'
        : `تعذر التحقق من الملف عبر الخادم (HTTP ${headRes.status}).`;
    console.warn('[R2 HEAD Proxy Warning]:', {
      filename: params.filename,
      key: targetKey,
      status: headRes.status,
      reason
    });
    return {
      exists: headRes.status !== 404,
      accessible: false,
      key: targetKey,
      downloadURL: targetUrl,
      statusCode: headRes.status,
      errorCode: `HTTP_${headRes.status}`,
      reason
    };
  } catch (headErr: any) {
    console.warn('[R2 HEAD Proxy Network Error]:', headErr);
    return {
      exists: false,
      accessible: false,
      key: targetKey,
      downloadURL: targetUrl,
      errorCode: 'NETWORK_ERROR',
      reason: 'تعذر الاتصال بخادم التحقق من الملفات السحابية مؤقتاً.'
    };
  }
}

export async function uploadAndVerifyRequestNoticeFile(
  file: File,
  params: {
    recordId: string;
    procedureType: 'طلب' | 'إنذار';
    uploadedById?: string;
    uploadedBy?: string;
  }
) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('لا يوجد اتصال بالإنترنت حالياً. يرجى الاتصال بالشبكة قبل رفع المستند.');
  }

  if (!params.recordId) {
    throw new Error('معرّف السجل مطلوب لربط المستند قبل الرفع.');
  }

  const validation = validateFile(file, REQUEST_NOTICE_ALLOWED_EXTENSIONS);
  if (!validation.valid) {
    throw new Error(validation.error || 'صيغة أو حجم الملف غير مدعوم.');
  }

  const detectedType = detectRequestNoticeAttachmentType(file.name, file.type);
  if (!detectedType) {
    throw new Error('يُسمح فقط برفع ملفات PDF وWord والصور.');
  }

  let fileToUpload = file;
  if (detectedType === 'image' && file.type && !file.type.includes('svg')) {
    try {
      fileToUpload = await compressImage(file);
    } catch {
      fileToUpload = file;
    }
  }

  // 1. Upload through scoped /api/upload endpoint, with automatic scoped presigned PUT fallback (e.g. >4.5MB on Vercel)
  let downloadURL = '';
  let resolvedStorageKey = '';
  let lastUploadError = '';
  let serverVerifiedFlag = false;

  const formData = new FormData();
  formData.append('file', fileToUpload, fileToUpload.name);

  const serverUploadEndpoint = `/api/upload?scope=requests_notices&recordId=${encodeURIComponent(
    params.recordId
  )}&filename=${encodeURIComponent(file.name)}`;

  try {
    const serverResponse = await fetch(serverUploadEndpoint, {
      method: 'POST',
      body: formData
    });

    if (serverResponse.ok) {
      const uploadResult = await serverResponse.json();
      downloadURL = String(uploadResult?.downloadURL || uploadResult?.url || '').trim();
      resolvedStorageKey = String(uploadResult?.key || '').trim();
      serverVerifiedFlag = Boolean(uploadResult?.verified);
    } else {
      const errText = await serverResponse.text().catch(() => '');
      lastUploadError = errText || serverResponse.statusText || `HTTP ${serverResponse.status}`;
      console.warn('[RequestNotice Upload]: /api/upload returned error, trying presigned PUT fallback:', {
        status: serverResponse.status,
        error: lastUploadError
      });
    }
  } catch (uploadErr: any) {
    lastUploadError = uploadErr?.message || String(uploadErr);
    console.warn('[RequestNotice Upload]: /api/upload network failure, trying presigned PUT fallback:', uploadErr);
  }

  if (!downloadURL) {
    try {
      const contentType = fileToUpload.type || 'application/octet-stream';
      const presignUrl = `/api/presign?scope=requests_notices&recordId=${encodeURIComponent(
        params.recordId
      )}&filename=${encodeURIComponent(file.name)}&contentType=${encodeURIComponent(contentType)}`;
      const presignResponse = await fetch(presignUrl);
      if (presignResponse.ok) {
        const { uploadUrl, downloadURL: presignedDownloadUrl, key } = await presignResponse.json();
        if (uploadUrl && presignedDownloadUrl) {
          const putResponse = await fetch(uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': contentType },
            body: fileToUpload
          });
          if (putResponse.ok) {
            downloadURL = String(presignedDownloadUrl).trim();
            resolvedStorageKey = String(key || '').trim();
          } else {
            lastUploadError = `فشل الرفع المباشر إلى R2 (HTTP ${putResponse.status})`;
          }
        }
      }
    } catch (presignErr: any) {
      lastUploadError = presignErr?.message || lastUploadError;
    }
  }

  if (!downloadURL || (!downloadURL.startsWith('http://') && !downloadURL.startsWith('https://'))) {
    throw new Error(
      `فشل رفع الملف "${file.name}" إلى وحدة التخزين السحابية Cloudflare R2${
        lastUploadError ? `: ${lastUploadError}` : '.'
      }`
    );
  }

  if (!resolvedStorageKey) {
    try {
      const parsed = new URL(downloadURL);
      resolvedStorageKey = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
    } catch {
      resolvedStorageKey = `uploads/requests_notices/${params.recordId}/${file.name}`;
    }
  }

  // 2. Non-blocking verification check via HeadObject (/api/verify) with graceful fallback
  let verificationStatus: 'verified' | 'unverified' = serverVerifiedFlag ? 'verified' : 'unverified';
  let verificationWarning: string | undefined;
  let verifiedMimeType = '';

  const verifyResult = await verifyStoredR2File({
    key: resolvedStorageKey,
    url: downloadURL,
    filename: file.name
  });

  if (verifyResult.accessible) {
    verificationStatus = 'verified';
    if (verifyResult.key) {
      resolvedStorageKey = verifyResult.key;
    }
    verifiedMimeType = verifyResult.contentType || '';
  } else {
    // Graceful fallback: upload itself succeeded and returned a valid URL/Key, so keep the attachment usable
    // while surfacing a clear non-blocking warning instead of stopping the user completely.
    verificationStatus = 'unverified';
    verificationWarning =
      verifyResult.reason ||
      'تم رفع الملف إلى Cloudflare R2، ولكن تعذر تأكيد التحقق عبر الخادم حالياً؛ يمكنك المتابعة أو إعادة الرفع عند الحاجة.';
    console.warn('[RequestNotice Upload Verification Fallback]:', {
      fileName: file.name,
      recordId: params.recordId,
      key: resolvedStorageKey,
      downloadURL,
      verifyResult
    });
  }

  const attachmentId = `rnatt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  // 3. Cache blob in IndexedDB for instant local preview/download (cloud URL remains primary across devices)
  try {
    await saveFileToIndexedDB(attachmentId, fileToUpload);
  } catch {
    // Non-blocking: cloud URL is saved in Firestore
  }

  const nowIso = new Date().toISOString();
  let uploadDate = nowIso.slice(0, 10);
  try {
    uploadDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  } catch {
    // Fallback to ISO date
  }

  return {
    id: attachmentId,
    recordId: params.recordId,
    procedureType: params.procedureType,
    name: file.name,
    type: detectedType,
    mimeType: file.type || verifiedMimeType || '',
    size: formatAttachmentSize(fileToUpload.size),
    sizeBytes: fileToUpload.size,
    fileUrl: downloadURL,
    downloadURL,
    storagePath: resolvedStorageKey,
    uploadDate,
    uploadedAt: nowIso,
    uploadedById: params.uploadedById || '',
    uploadedBy: params.uploadedBy || 'غير محدد',
    verificationStatus,
    ...(verificationWarning ? { verificationWarning } : {})
  };
}

export async function uploadAndVerifyServiceTicketFile(
  file: File,
  params: {
    ticketId: string;
    uploadedById?: string;
    uploadedBy?: string;
  }
) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('لا يوجد اتصال بالإنترنت حالياً. يرجى الاتصال بالشبكة قبل رفع المرفق.');
  }

  if (!params.ticketId) {
    throw new Error('معرّف التذكرة مطلوب لربط المرفق قبل الرفع.');
  }

  const validation = validateFile(file, REQUEST_NOTICE_ALLOWED_EXTENSIONS);
  if (!validation.valid) {
    throw new Error(validation.error || 'صيغة أو حجم الملف غير مدعوم.');
  }

  const detectedType = detectRequestNoticeAttachmentType(file.name, file.type);
  if (!detectedType) {
    throw new Error('يُسمح فقط برفع ملفات PDF وWord والصور.');
  }

  let fileToUpload = file;
  if (detectedType === 'image' && file.type && !file.type.includes('svg')) {
    try {
      fileToUpload = await compressImage(file);
    } catch {
      fileToUpload = file;
    }
  }

  let downloadURL = '';
  let resolvedStorageKey = '';
  let lastUploadError = '';
  let serverVerifiedFlag = false;

  const formData = new FormData();
  formData.append('file', fileToUpload, fileToUpload.name);

  const serverUploadEndpoint = `/api/upload?scope=service_tickets&recordId=${encodeURIComponent(
    params.ticketId
  )}&filename=${encodeURIComponent(file.name)}`;

  try {
    const serverResponse = await fetch(serverUploadEndpoint, {
      method: 'POST',
      body: formData
    });

    if (serverResponse.ok) {
      const uploadResult = await serverResponse.json();
      downloadURL = String(uploadResult?.downloadURL || uploadResult?.url || '').trim();
      resolvedStorageKey = String(uploadResult?.key || '').trim();
      serverVerifiedFlag = Boolean(uploadResult?.verified);
    } else {
      const errText = await serverResponse.text().catch(() => '');
      lastUploadError = errText || serverResponse.statusText || `HTTP ${serverResponse.status}`;
      console.warn('[ServiceTicket Upload]: /api/upload returned error, trying presigned PUT fallback:', {
        status: serverResponse.status,
        error: lastUploadError
      });
    }
  } catch (uploadErr: any) {
    lastUploadError = uploadErr?.message || String(uploadErr);
    console.warn('[ServiceTicket Upload]: /api/upload network failure, trying presigned PUT fallback:', uploadErr);
  }

  if (!downloadURL) {
    try {
      const contentType = fileToUpload.type || 'application/octet-stream';
      const presignUrl = `/api/presign?scope=service_tickets&recordId=${encodeURIComponent(
        params.ticketId
      )}&filename=${encodeURIComponent(file.name)}&contentType=${encodeURIComponent(contentType)}`;
      const presignResponse = await fetch(presignUrl);
      if (presignResponse.ok) {
        const { uploadUrl, downloadURL: presignedDownloadUrl, key } = await presignResponse.json();
        if (uploadUrl && presignedDownloadUrl) {
          const putResponse = await fetch(uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': contentType },
            body: fileToUpload
          });
          if (putResponse.ok) {
            downloadURL = String(presignedDownloadUrl).trim();
            resolvedStorageKey = String(key || '').trim();
          } else {
            lastUploadError = `فشل الرفع المباشر إلى R2 (HTTP ${putResponse.status})`;
          }
        }
      }
    } catch (presignErr: any) {
      lastUploadError = presignErr?.message || lastUploadError;
    }
  }

  if (!downloadURL || (!downloadURL.startsWith('http://') && !downloadURL.startsWith('https://'))) {
    throw new Error(
      `فشل رفع الملف "${file.name}" إلى وحدة التخزين السحابية Cloudflare R2${
        lastUploadError ? `: ${lastUploadError}` : '.'
      }`
    );
  }

  if (!resolvedStorageKey) {
    try {
      const parsed = new URL(downloadURL);
      resolvedStorageKey = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
    } catch {
      resolvedStorageKey = `uploads/service_tickets/${params.ticketId}/${file.name}`;
    }
  }

  let verificationStatus: 'verified' | 'unverified' = serverVerifiedFlag ? 'verified' : 'unverified';
  let verificationWarning: string | undefined;
  let verifiedMimeType = '';

  const verifyResult = await verifyStoredR2File({
    key: resolvedStorageKey,
    url: downloadURL,
    filename: file.name
  });

  if (verifyResult.accessible) {
    verificationStatus = 'verified';
    if (verifyResult.key) {
      resolvedStorageKey = verifyResult.key;
    }
    verifiedMimeType = verifyResult.contentType || '';
  } else {
    verificationStatus = 'unverified';
    verificationWarning =
      verifyResult.reason ||
      'تم رفع الملف إلى Cloudflare R2، ولكن تعذر تأكيد التحقق عبر الخادم حالياً؛ يمكنك المتابعة أو إعادة الرفع عند الحاجة.';
    console.warn('[ServiceTicket Upload Verification Fallback]:', {
      fileName: file.name,
      ticketId: params.ticketId,
      key: resolvedStorageKey,
      downloadURL,
      verifyResult
    });
  }

  const attachmentId = `tkatt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  try {
    await saveFileToIndexedDB(attachmentId, fileToUpload);
  } catch {
    // Non-blocking: cloud URL is saved in Firestore
  }

  const nowIso = new Date().toISOString();
  let uploadDate = nowIso.slice(0, 10);
  try {
    uploadDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  } catch {
    // Fallback to ISO date
  }

  return {
    id: attachmentId,
    ticketId: params.ticketId,
    name: file.name,
    type: detectedType,
    mimeType: file.type || verifiedMimeType || '',
    size: formatAttachmentSize(fileToUpload.size),
    sizeBytes: fileToUpload.size,
    fileUrl: downloadURL,
    downloadURL,
    storagePath: resolvedStorageKey,
    uploadDate,
    uploadedAt: nowIso,
    uploadedById: params.uploadedById || '',
    uploadedBy: params.uploadedBy || 'غير محدد',
    verificationStatus,
    ...(verificationWarning ? { verificationWarning } : {})
  };
}





