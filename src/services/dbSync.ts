import { db } from "./firebase";
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  getDoc,
  onSnapshot,
  writeBatch,
  setDoc,
  getDocFromServer,
  getDocsFromServer,
  runTransaction,
  query,
  where,
  FieldValue
} from "firebase/firestore";
import type {
  AgendaTicket,
  AgendaTicketStatus,
  AuditLog,
  Client,
  HearingSession,
  RequestNoticeAttachment,
  RequestNoticeProcedureType,
  RequestNoticeRecord,
  ServiceTicket,
  ServiceTicketAttachment,
  ServiceTicketStatus,
  ServiceTicketTypeOption
} from "../types";
import {
  normalizeServiceTicketDate,
  sanitizeServiceTicketPostponementHistory
} from "../utils/agendaServiceTicketsSync";

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write"
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
  };
}

// Global error handler conforming to requirements
export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errMsg = (error instanceof Error ? error.message : String(error)) || '';
  const errCode = (error as any)?.code || '';

  // Handle transient offline / reconnecting states gracefully without crashing the app
  const isOfflineOrUnavailable = 
    errCode === 'unavailable' ||
    errCode === 'failed-precondition' ||
    errMsg.includes('offline') ||
    errMsg.includes('unavailable') ||
    errMsg.includes('Could not reach Cloud Firestore backend') ||
    errMsg.includes('The operation could not be completed') ||
    errMsg.includes('Connection failed') ||
    errMsg.includes('network') ||
    errMsg.includes('Network Error');

  if (isOfflineOrUnavailable) {
    console.warn(`[Firestore ${operationType} - ${path}] Network is currently unavailable or client is operating in offline mode. Continuing with local cache.`);
    return;
  }

  const errInfo: FirestoreErrorInfo = {
    error: errMsg,
    authInfo: {
      userId: null,
      email: null
    },
    operationType,
    path
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
}

// Validate connection on boot
export async function testFirestoreConnection() {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && (error.message || '').includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

// Subscribe with onSnapshot
export function subscribeCollection<T extends { id: string }>(
  collectionName: string,
  callback: (items: T[]) => void,
  seedData?: T[]
) {
  const colRef = collection(db, collectionName);

  return onSnapshot(
    colRef,
    async (snapshot) => {
      if (snapshot.empty) {
        const isSeeded = localStorage.getItem(`seeded_${collectionName}`) === 'true';
        if (seedData && seedData.length > 0 && !isSeeded) {
          console.log(`Initializing collection ${collectionName} with seed data...`);
          try {
            localStorage.setItem(`seeded_${collectionName}`, 'true');
            const batch = writeBatch(db);
            seedData.forEach((item) => {
              const docRef = doc(db, collectionName, item.id);
              batch.set(docRef, item);
            });
            await batch.commit();
            callback(seedData);
            return;
          } catch (err) {
            console.error(`Failed to seed collection ${collectionName}:`, err);
          }
        }
        localStorage.setItem(`seeded_${collectionName}`, 'true');
        callback([]);
        return;
      }

      localStorage.setItem(`seeded_${collectionName}`, 'true');

      const items: T[] = [];
      snapshot.forEach((doc) => {
        items.push({ id: doc.id, ...doc.data() } as T);
      });

      callback(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, collectionName);
    }
  );
}

// Deep sanitizer to strip undefined values so Firestore never throws Unsupported field value: undefined
export function sanitizeForFirestore<T>(data: T): T {
  if (data === undefined) {
    return null as any;
  }
  if (data === null || typeof data !== 'object') {
    return data;
  }
  if (data instanceof FieldValue || typeof (data as any)._methodName === 'string') {
    return data;
  }
  if (Array.isArray(data)) {
    return data
      .filter(item => item !== undefined)
      .map(item => sanitizeForFirestore(item)) as any;
  }
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(data as Record<string, any>)) {
    if (value !== undefined) {
      clean[key] = sanitizeForFirestore(value);
    }
  }
  return clean as T;
}

// Firestore CRUD operations:

// 1. Create (Add document)
export async function addFirestoreDoc(collectionName: string, data: any, customId?: string) {
  const path = collectionName;
  try {
    const sanitized = sanitizeForFirestore(data);
    if (customId) {
      const docRef = doc(db, collectionName, customId);
      const dataToSave = { ...sanitized, id: customId };
      await setDoc(docRef, dataToSave, { merge: true });
      return { id: customId, ...dataToSave };
    } else {
      const colRef = collection(db, collectionName);
      const docRef = await addDoc(colRef, sanitized);
      await setDoc(docRef, { ...sanitized, id: docRef.id }, { merge: true });
      return { id: docRef.id, ...sanitized };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    throw error;
  }
}

// Synchronize centralized office settings (including General Director identity) across Firestore settings documents
export async function syncCentralOfficeSettingsDoc(settingsPayload: Record<string, any>) {
  const docId = settingsPayload?.id || 'office_settings';
  const cleanPayload = sanitizeForFirestore({
    ...settingsPayload,
    id: docId,
  });
  await Promise.all([
    setDoc(doc(db, 'settings', docId), cleanPayload, { merge: true }),
    setDoc(doc(db, 'office_settings', docId), cleanPayload, { merge: true }),
  ]);
  return cleanPayload;
}

// Create immutable append-only user activity log entry
export async function addAuditLogDoc(entry: AuditLog) {
  const rawId = String(entry?.id || `log-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeId = rawId.slice(0, 128) || `log-${Date.now()}`;
  const path = `auditLogs/${safeId}`;
  try {
    const cleanChanges = Array.isArray(entry.changes)
      ? entry.changes.slice(0, 40).map((ch) => ({
          field: String(ch.field || '').slice(0, 120),
          label: String(ch.label || '').slice(0, 200),
          before: String(ch.before ?? '—').slice(0, 1000),
          after: String(ch.after ?? '—').slice(0, 1000)
        }))
      : undefined;

    const payload = sanitizeForFirestore({
      ...entry,
      id: safeId,
      ...(cleanChanges && cleanChanges.length > 0 ? { changes: cleanChanges } : {})
    });

    // Remove undefined/empty optional changes array & ensure zero secret fields
    if (!cleanChanges || cleanChanges.length === 0) {
      delete (payload as any).changes;
    }
    delete (payload as any).password;
    delete (payload as any).passwordConfirm;
    delete (payload as any).token;
    delete (payload as any).secret;

    const docRef = doc(db, 'auditLogs', safeId);
    await setDoc(docRef, payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
    throw error;
  }
}

// 2. Update document
export async function updateFirestoreDoc(collectionName: string, docId: string, data: any) {
  if (!docId) return;
  const path = `${collectionName}/${docId}`;
  try {
    const docRef = doc(db, collectionName, docId);
    const sanitized = sanitizeForFirestore(data);
    await setDoc(docRef, sanitized, { merge: true });
  } catch (error) {
    console.error(`Firestore update error for ${path}:`, error);
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

// Save and verify a HearingSession in Firestore using its stable ID (full document replacement + server read-back)
export async function saveSessionDoc(session: HearingSession): Promise<HearingSession> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('تعذر حفظ تعديلات الجلسة: لا يوجد اتصال بالإنترنت حالياً. يرجى الاتصال بالشبكة والمحاولة مرة أخرى.');
  }
  if (!session || !session.id) {
    throw new Error('معرّف الجلسة غير صالح أو مفقود.');
  }

  const docId = String(session.id).trim();
  const path = `sessions/${docId}`;
  const docRef = doc(db, 'sessions', docId);
  const sanitized = sanitizeForFirestore({ ...session, id: docId }) as HearingSession;

  try {
    // Full overwrite preserves the exact stable doc ID while cleanly removing cleared optional fields
    await setDoc(docRef, sanitized);

    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      const serverSnap = await getDocFromServer(docRef);
      if (!serverSnap.exists()) {
        throw new Error('لم يتم تأكيد وجود سجل الجلسة في قاعدة البيانات بعد الحفظ.');
      }
      const serverData = { id: serverSnap.id, ...(serverSnap.data() as any) } as HearingSession;
      if (
        serverData.date !== sanitized.date ||
        serverData.time !== sanitized.time ||
        (sanitized.court || '') !== (serverData.court || '') ||
        (sanitized.circuit || '') !== (serverData.circuit || '')
      ) {
        await setDoc(docRef, sanitized);
        const recheckSnap = await getDocFromServer(docRef);
        if (!recheckSnap.exists()) {
          throw new Error('لم يتم تأكيد تطابق تعديلات الجلسة على الخادم.');
        }
        return { id: recheckSnap.id, ...(recheckSnap.data() as any) } as HearingSession;
      }
      return serverData;
    }

    return sanitized;
  } catch (error) {
    console.error(`Firestore session save error for ${path}:`, error);
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export function buildClearClientDocumentPatch(docKind: 'idCard' | 'powerOfAttorney'): Partial<Client> {
  if (docKind === 'idCard') {
    return { idCardUrl: '', idCardName: '' };
  }
  return { powerOfAttorneyUrl: '', powerOfAttorneyName: '' };
}

// Targeted document removal for a client: clears ONLY idCard OR powerOfAttorney fields in Firestore
export async function deleteClientDocumentDoc(params: {
  clientId: string;
  docKind: 'idCard' | 'powerOfAttorney';
}): Promise<Partial<Client>> {
  const { clientId, docKind } = params;
  if (!clientId) {
    throw new Error('معرّف الموكل مطلوب لحذف المستند.');
  }

  const docRef = doc(db, 'clients', clientId);
  const clearPatch = buildClearClientDocumentPatch(docKind);
  const urlField = docKind === 'idCard' ? 'idCardUrl' : 'powerOfAttorneyUrl';
  const nameField = docKind === 'idCard' ? 'idCardName' : 'powerOfAttorneyName';

  try {
    await setDoc(docRef, clearPatch, { merge: true });

    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      const serverSnap = await getDocFromServer(docRef);
      if (serverSnap.exists()) {
        const data = serverSnap.data() as Record<string, any>;
        if (String(data?.[urlField] || '').trim() || String(data?.[nameField] || '').trim()) {
          await updateDoc(docRef, clearPatch);
        }
      }
    }

    return clearPatch;
  } catch (error) {
    console.error(`Firestore client document delete error for clients/${clientId}:`, error);
    handleFirestoreError(error, OperationType.UPDATE, `clients/${clientId}`);
    throw error;
  }
}

// 3. Delete document
export async function deleteFirestoreDoc(collectionName: string, docId: string) {
  const path = `${collectionName}/${docId}`;
  try {
    const docRef = doc(db, collectionName, docId);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
    throw error;
  }
}

// Permanently delete document and record deletion in re_deleted_entities
export async function markEntityAsDeleted(collectionName: string, docId: string) {
  const path = `${collectionName}/${docId}`;

  // 1. Delete document from collection
  try {
    const docRef = doc(db, collectionName, docId);
    await deleteDoc(docRef);
  } catch (error) {
    console.error(`Error deleting doc ${path}:`, error);
  }

  // 2. Save tombstone record in re_deleted_entities collection for historical logging
  try {
    const delRef = doc(db, 're_deleted_entities', docId);
    await setDoc(delRef, {
      id: docId,
      collectionName,
      deletedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error(`Error recording deletion in re_deleted_entities for ${docId}:`, error);
  }
}

// 4. Get documents (Get all)
export async function getFirestoreDocs<T>(collectionName: string): Promise<T[]> {
  const path = collectionName;
  try {
    const colRef = collection(db, collectionName);
    const querySnapshot = await getDocs(colRef);
    const items: T[] = [];
    querySnapshot.forEach((doc) => {
      items.push({ id: doc.id, ...doc.data() } as T);
    });
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
    return [];
  }
}

// 5. Process rent collection and receipt persistence in Firestore
export async function processRentCollectionTransaction(params: {
  duesToProcess: any[];
  receiptsToCreate: Array<{ id: string; data: any }>;
  dueUpdates: Array<{ id: string; data: any }>;
}) {
  const { duesToProcess, receiptsToCreate, dueUpdates } = params;

  // Step 1: Read and verify latest due status directly from Firestore to prevent double collection
  for (const due of duesToProcess) {
    try {
      const dueRef = doc(db, "re_dues", due.id);
      const dueSnap = await getDoc(dueRef);
      if (dueSnap.exists()) {
        const freshData = dueSnap.data();
        const isCollected =
          freshData.status === "collected" ||
          freshData.collectionStatus === "collected" ||
          freshData.payoutStatus === "paid_out" ||
          freshData.status === "paid_out" ||
          (freshData.collectedAmount || 0) > 0 ||
          !!freshData.receiptNumber ||
          !!freshData.paidDate;

        if (isCollected) {
          throw new Error(`ALREADY_COLLECTED:${freshData.forMonthYear || due.forMonthYear}`);
        }
      }
    } catch (err: any) {
      if (err instanceof Error && err.message.startsWith("ALREADY_COLLECTED:")) {
        const monthStr = err.message.split(":")[1];
        throw new Error(`🚫 تم منع تكرار التحصيل: شهر (${monthStr}) تم تحصيله بالفعل في قاعدة البيانات.`);
      }
      // If reading fails due to network/transient issue, proceed with write
    }
  }

  // Step 2: Atomic Batch Write for dues updates and collection receipts
  try {
    const batch = writeBatch(db);

    for (const updateItem of dueUpdates) {
      const dueRef = doc(db, "re_dues", updateItem.id);
      const sanitizedDueData = sanitizeForFirestore(updateItem.data || {});
      batch.set(dueRef, sanitizedDueData, { merge: true });
    }

    for (const receiptItem of receiptsToCreate) {
      const receiptRef = doc(db, "re_collections", receiptItem.id);
      const sanitizedReceiptData = sanitizeForFirestore(receiptItem.data || {});
      batch.set(receiptRef, { id: receiptItem.id, ...sanitizedReceiptData }, { merge: true });
    }

    await batch.commit();

    // Step 3: Positive verification of persistence
    for (const receiptItem of receiptsToCreate) {
      const receiptRef = doc(db, "re_collections", receiptItem.id);
      const checkSnap = await getDoc(receiptRef);
      if (!checkSnap.exists()) {
        // Direct setDoc fallback to guarantee write
        await setDoc(receiptRef, { id: receiptItem.id, ...sanitizeForFirestore(receiptItem.data || {}) }, { merge: true });
      }
    }
  } catch (batchError: any) {
    console.warn("Batch write error, attempting direct setDoc persistence fallback:", batchError);
    try {
      for (const updateItem of dueUpdates) {
        const dueRef = doc(db, "re_dues", updateItem.id);
        await setDoc(dueRef, sanitizeForFirestore(updateItem.data || {}), { merge: true });
      }
      for (const receiptItem of receiptsToCreate) {
        const receiptRef = doc(db, "re_collections", receiptItem.id);
        await setDoc(receiptRef, { id: receiptItem.id, ...sanitizeForFirestore(receiptItem.data || {}) }, { merge: true });
      }
    } catch (fallbackError: any) {
      console.error("Critical persistence failure for collection receipts:", fallbackError);
      throw new Error(fallbackError?.message || "تعذر حفظ عملية التحصيل وسند القبض في قاعدة البيانات السحابية. يرجى المحاولة مرة أخرى.");
    }
  }
}

// 6. Save commission status using robust sanitized setDoc with merge
export async function saveCommissionStatusDoc(statusRecord: any) {
  if (!statusRecord || !statusRecord.id) {
    throw new Error("بيانات غير مكتملة: Document ID مطلوب لحفظ حالة العمولة");
  }

  const rawId = String(statusRecord.id).trim();
  if (!rawId) {
    throw new Error("Document ID غير صالح لحفظ حالة العمولة");
  }

  const cleanDocId = rawId.replace(/\s+/g, "_");
  
  // Sanitize data to prevent any undefined field error in Firestore
  const sanitizedData: Record<string, any> = {
    id: cleanDocId,
    propertyId: statusRecord.propertyId || '',
    propertyName: statusRecord.propertyName || '',
    ownerId: statusRecord.ownerId || '',
    ownerName: statusRecord.ownerName || '',
    forMonthYear: statusRecord.forMonthYear || '',
    status: statusRecord.status || 'collected',
    isCollectedFromOwner: Boolean(statusRecord.isCollectedFromOwner ?? true),
    amountCollectedFromOwner: Number(statusRecord.amountCollectedFromOwner) || 0,
    collectionDate: statusRecord.collectionDate || new Date().toISOString().slice(0, 10),
    paymentMethod: statusRecord.paymentMethod || 'نقدي',
    referenceNumber: statusRecord.referenceNumber ? String(statusRecord.referenceNumber).trim() : '',
    notes: statusRecord.notes ? String(statusRecord.notes).trim() : '',
    updatedAt: statusRecord.updatedAt || new Date().toISOString().slice(0, 10),
    updatedBy: statusRecord.updatedBy || 'غير محدد',
    updatedById: statusRecord.updatedById || '',
    receipts: Array.isArray(statusRecord.receipts)
      ? statusRecord.receipts.map((r: any) => ({
          id: r.id || `rec_${Date.now()}`,
          receiptNumber: r.receiptNumber || statusRecord.referenceNumber || '',
          propertyId: r.propertyId || statusRecord.propertyId || '',
          propertyName: r.propertyName || statusRecord.propertyName || '',
          ownerId: r.ownerId || statusRecord.ownerId || '',
          ownerName: r.ownerName || statusRecord.ownerName || '',
          forMonthYear: r.forMonthYear || statusRecord.forMonthYear || '',
          amount: Number(r.amount) || 0,
          date: r.date || statusRecord.collectionDate || '',
          paymentMethod: r.paymentMethod || statusRecord.paymentMethod || 'نقدي',
          referenceNumber: r.referenceNumber || statusRecord.referenceNumber || '',
          notes: r.notes || '',
          collectedBy: r.collectedBy || statusRecord.updatedBy || 'غير محدد',
          collectedById: r.collectedById || statusRecord.updatedById || '',
          createdAt: r.createdAt || statusRecord.updatedAt || ''
        }))
      : []
  };

  // Copy any additional custom properties while omitting undefined values
  Object.keys(statusRecord).forEach(key => {
    if (statusRecord[key] !== undefined && sanitizedData[key] === undefined) {
      sanitizedData[key] = statusRecord[key];
    }
  });

  const docRef = doc(db, "re_commission_statuses", cleanDocId);

  try {
    await setDoc(docRef, sanitizedData, { merge: true });
    return sanitizedData;
  } catch (error: any) {
    console.error(`Error saving commission status doc ${cleanDocId}:`, error?.message || error, error?.stack || "");
    handleFirestoreError(error, OperationType.WRITE, `re_commission_statuses/${cleanDocId}`);
    throw error;
  }
}

// 7. Atomic WriteBatch Revert for Rent Collections (Requirement #1, #2, #3, #4, #5)
export interface RevertBatchItem {
  dueId: string;
  dueDataToSet: any;
  collectionIdsToRevert: string[];
  payoutIdsToRevert: string[];
  commissionStatusIdsToReset: string[];
}

export async function executeRevertRentCollectionBatch(items: RevertBatchItem[]) {
  if (!items || items.length === 0) return;

  try {
    const batch = writeBatch(db);

    for (const item of items) {
      // 1. Restructure & set re_dues doc to uncollected/pending/overdue
      const dueRef = doc(db, "re_dues", item.dueId);
      batch.set(dueRef, item.dueDataToSet, { merge: true });

      // 2. Mark collection receipts as reverted & cancelled
      for (const collId of item.collectionIdsToRevert) {
        if (!collId) continue;
        const collRef = doc(db, "re_collections", collId);
        batch.set(collRef, {
          status: 'reverted',
          isCancelled: true,
          amountPaid: 0,
          notes: 'تم الرجوع عن التحصيل (إلغاء عملية السداد)',
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }

      // 3. Mark payouts as reverted & cancelled
      for (const payoutId of item.payoutIdsToRevert) {
        if (!payoutId) continue;
        const payoutRef = doc(db, "re_payouts", payoutId);
        batch.set(payoutRef, {
          status: 'reverted',
          isCancelled: true,
          netAmountPaid: 0,
          notes: 'تم إلغاء سداد المالك للرجوع عن تحصيل الإيجار',
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }

      // 4. Reset commission status
      for (const commId of item.commissionStatusIdsToReset) {
        if (!commId) continue;
        const commRef = doc(db, "re_commission_statuses", commId);
        batch.set(commRef, {
          status: 'uncollected',
          isPaid: false,
          paidAmount: 0,
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }
    }

    // Atomically commit batch to Firestore
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, "re_dues/re_collections/revert_batch");
  }
}

// 8. Save rent adjustment per tenant and month
export async function saveRentAdjustmentDoc(adjustment: any) {
  if (!adjustment || !adjustment.tenantId || !adjustment.forMonthYear) {
    throw new Error("بيانات غير مكتملة: tenantId و forMonthYear مطلوبان لحفظ تعديل الإيجار");
  }

  const rawId = adjustment.id || `adj_${adjustment.tenantId}_${adjustment.forMonthYear}`;
  const cleanDocId = String(rawId).trim().replace(/\s+/g, "_");
  const dataToSave = { 
    ...adjustment, 
    id: cleanDocId,
    updatedAt: adjustment.updatedAt || new Date().toISOString()
  };
  const docRef = doc(db, "re_rent_adjustments", cleanDocId);

  try {
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      await updateDoc(docRef, dataToSave);
    } else {
      await setDoc(docRef, dataToSave);
    }

    // Update local storage cache for instant offline/reload resilience
    try {
      const cached: any[] = JSON.parse(localStorage.getItem('re_rent_adjustments_cache') || '[]');
      const index = cached.findIndex(a => a.id === cleanDocId || (a.tenantId === dataToSave.tenantId && a.forMonthYear === dataToSave.forMonthYear));
      if (index >= 0) {
        cached[index] = dataToSave;
      } else {
        cached.push(dataToSave);
      }
      localStorage.setItem('re_rent_adjustments_cache', JSON.stringify(cached));
    } catch (e) {}

    return dataToSave;
  } catch (error: any) {
    console.error(error?.message || error, error?.stack || "");
    handleFirestoreError(error, OperationType.WRITE, `re_rent_adjustments/${cleanDocId}`);
    throw error;
  }
}

// 9. Atomic Real Estate Backup & Restore Batch Execution
export interface RealEstateBackupPayload {
  appId?: string;
  appName?: string;
  module?: string;
  version?: string;
  createdAt?: string;
  exportedBy?: string;
  filename?: string;
  data: {
    owners?: any[];
    properties?: any[];
    units?: any[];
    tenants?: any[];
    collections?: any[];
    payouts?: any[];
    expenses?: any[];
    advances?: any[];
    dues?: any[];
    commissionStatuses?: any[];
    deletedDues?: any[];
    rentAdjustments?: any[];
    logs?: any[];
  };
}

// Fetch all real estate records directly from live primary Firestore database
export async function fetchRealEstateLiveSnapshot(): Promise<RealEstateBackupPayload['data']> {
  const [
    reOwners,
    reProperties,
    reUnits,
    reTenants,
    reCollections,
    rePayouts,
    reExpenses,
    reAdvances,
    reDues,
    reCommStatuses,
    reDeletedDues,
    reRentAdjustments,
    reLogs
  ] = await Promise.all([
    getFirestoreDocs<any>('re_owners').catch(() => []),
    getFirestoreDocs<any>('re_properties').catch(() => []),
    getFirestoreDocs<any>('re_units').catch(() => []),
    getFirestoreDocs<any>('re_tenants').catch(() => []),
    getFirestoreDocs<any>('re_collections').catch(() => []),
    getFirestoreDocs<any>('re_payouts').catch(() => []),
    getFirestoreDocs<any>('re_expenses').catch(() => []),
    getFirestoreDocs<any>('re_advances').catch(() => []),
    getFirestoreDocs<any>('re_dues').catch(() => []),
    getFirestoreDocs<any>('re_commission_statuses').catch(() => []),
    getFirestoreDocs<any>('re_deleted_dues').catch(() => []),
    getFirestoreDocs<any>('re_rent_adjustments').catch(() => []),
    getFirestoreDocs<any>('re_logs').catch(() => [])
  ]);

  return {
    owners: reOwners || [],
    properties: reProperties || [],
    units: reUnits || [],
    tenants: reTenants || [],
    collections: reCollections || [],
    payouts: rePayouts || [],
    expenses: reExpenses || [],
    advances: reAdvances || [],
    dues: reDues || [],
    commissionStatuses: reCommStatuses || [],
    deletedDues: reDeletedDues || [],
    rentAdjustments: reRentAdjustments || [],
    logs: reLogs || []
  };
}

export async function restoreRealEstateBackupBatch(backupData: RealEstateBackupPayload['data']) {
  if (!backupData) return;

  const collectionsMap: { [key: string]: any[] } = {
    re_owners: backupData.owners || [],
    re_properties: backupData.properties || [],
    re_units: backupData.units || [],
    re_tenants: backupData.tenants || [],
    re_collections: backupData.collections || [],
    re_payouts: backupData.payouts || [],
    re_expenses: backupData.expenses || [],
    re_advances: backupData.advances || [],
    re_dues: backupData.dues || [],
    re_commission_statuses: backupData.commissionStatuses || [],
    re_deleted_dues: backupData.deletedDues || [],
    re_rent_adjustments: backupData.rentAdjustments || [],
    re_logs: backupData.logs || []
  };

  const collectionNames = Object.keys(collectionsMap);

  try {
    // Step 1: Collect existing doc IDs and execute deletes first
    const deleteOps: Array<{ colName: string; id: string }> = [];

    for (const colName of collectionNames) {
      const existingDocs = await getFirestoreDocs<{ id: string }>(colName).catch(() => []);
      for (const docItem of existingDocs) {
        if (docItem.id) {
          deleteOps.push({ colName, id: docItem.id });
        }
      }
    }

    const BATCH_SIZE = 450;

    // Execute deletes in chunks
    for (let i = 0; i < deleteOps.length; i += BATCH_SIZE) {
      const chunk = deleteOps.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        batch.delete(doc(db, op.colName, op.id));
      }
      await batch.commit();
    }

    // Step 2: Prepare and execute set operations for restored backup data
    const setOps: Array<{ colName: string; id: string; data: any }> = [];
    for (const colName of collectionNames) {
      const items = collectionsMap[colName] || [];
      for (const item of items) {
        if (item && item.id) {
          setOps.push({ colName, id: item.id, data: item });
        }
      }
    }

    // Execute sets in chunks
    for (let i = 0; i < setOps.length; i += BATCH_SIZE) {
      const chunk = setOps.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        batch.set(doc(db, op.colName, op.id), op.data);
      }
      await batch.commit();
    }

    // Step 3: Remove tombstones from re_deleted_entities for restored items
    try {
      const restoredIds = new Set<string>();
      Object.values(collectionsMap).forEach(arr => {
        arr.forEach((item: any) => {
          if (item?.id) restoredIds.add(item.id);
        });
      });
      for (const id of restoredIds) {
        await deleteDoc(doc(db, 're_deleted_entities', id)).catch(() => {});
      }
    } catch (e) {}
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, "real_estate_backup_restore_batch");
  }
}

// 9. Complete Judicial Portal & System-wide Backup & Restore
export interface FullSystemBackupPayload {
  appId: string;
  appName?: string;
  version: string;
  exportDate: string;
  exportedBy: string;
  data: {
    users?: any[];
    clients?: any[];
    companies?: any[];
    cases?: any[];
    sessions?: any[];
    auditLogs?: any[];
    tasks?: any[];
    opponents?: any[];
    notifications?: any[];
    office_settings?: any;
    settings?: Record<string, any>;
    // Optional full Real Estate dataset included inside system backup
    realEstate?: RealEstateBackupPayload['data'];
  };
}

// Fetch all collections directly from central Firestore and localStorage settings for a complete snapshot
export async function createFullSystemBackupSnapshot(currentUserFullName: string): Promise<FullSystemBackupPayload> {
  const [
    users,
    clients,
    companies,
    cases,
    sessions,
    auditLogs,
    tasks,
    opponents,
    notifications,
    settingsDocs,
    officeSettingsDocs,
    // Real estate docs
    reOwners,
    reProperties,
    reUnits,
    reTenants,
    reCollections,
    rePayouts,
    reExpenses,
    reAdvances,
    reDues,
    reCommStatuses,
    reDeletedDues,
    reLogs
  ] = await Promise.all([
    getFirestoreDocs<any>('users').catch(() => []),
    getFirestoreDocs<any>('clients').catch(() => []),
    getFirestoreDocs<any>('companies').catch(() => []),
    getFirestoreDocs<any>('cases').catch(() => []),
    getFirestoreDocs<any>('sessions').catch(() => []),
    getFirestoreDocs<any>('auditLogs').catch(() => []),
    getFirestoreDocs<any>('tasks').catch(() => []),
    getFirestoreDocs<any>('opponents').catch(() => []),
    getFirestoreDocs<any>('notifications').catch(() => []),
    getFirestoreDocs<any>('settings').catch(() => []),
    getFirestoreDocs<any>('office_settings').catch(() => []),
    getFirestoreDocs<any>('re_owners').catch(() => []),
    getFirestoreDocs<any>('re_properties').catch(() => []),
    getFirestoreDocs<any>('re_units').catch(() => []),
    getFirestoreDocs<any>('re_tenants').catch(() => []),
    getFirestoreDocs<any>('re_collections').catch(() => []),
    getFirestoreDocs<any>('re_payouts').catch(() => []),
    getFirestoreDocs<any>('re_expenses').catch(() => []),
    getFirestoreDocs<any>('re_advances').catch(() => []),
    getFirestoreDocs<any>('re_dues').catch(() => []),
    getFirestoreDocs<any>('re_commission_statuses').catch(() => []),
    getFirestoreDocs<any>('re_deleted_dues').catch(() => []),
    getFirestoreDocs<any>('re_logs').catch(() => [])
  ]);

  // Capture local settings keys
  const settingsKeys = [
    'romeih_office_name',
    'romeih_office_subtitle',
    'romeih_office_address',
    'romeih_office_whatsapp',
    'romeih_office_email',
    'romeih_numbering_system',
    'romeih_tpl_session',
    'romeih_tpl_task',
    'romeih_general_director_assigned',
    'romeih_settings_unlocked'
  ];

  const localSettings: Record<string, any> = {};
  settingsKeys.forEach(k => {
    const val = localStorage.getItem(k);
    if (val !== null) {
      localSettings[k] = val;
    }
  });

  return {
    appId: 'romeih_judicial_portal',
    appName: 'مؤسسة رميح للمحاماة والاستشارات القانونية',
    version: '2.0',
    exportDate: new Date().toISOString(),
    exportedBy: currentUserFullName || 'غير محدد',
    data: {
      users,
      clients,
      companies,
      cases,
      sessions,
      auditLogs,
      tasks,
      opponents,
      notifications,
      office_settings:
        settingsDocs?.find((d: any) => d?.id === 'office_settings') ||
        settingsDocs?.[0] ||
        officeSettingsDocs?.[0] ||
        null,
      settings: localSettings,
      realEstate: {
        owners: reOwners,
        properties: reProperties,
        units: reUnits,
        tenants: reTenants,
        collections: reCollections,
        payouts: rePayouts,
        expenses: reExpenses,
        advances: reAdvances,
        dues: reDues,
        commissionStatuses: reCommStatuses,
        deletedDues: reDeletedDues,
        logs: reLogs
      }
    }
  };
}

// Restore full system backup directly to central Firestore & local storage
export async function restoreFullSystemBackup(backupData: FullSystemBackupPayload['data']) {
  if (!backupData) {
    throw new Error('بيانات النسخة الاحتياطية فارغة أو غير صالحة.');
  }

  const collectionsMap: { [key: string]: any[] } = {
    users: backupData.users || [],
    clients: backupData.clients || [],
    companies: backupData.companies || [],
    cases: backupData.cases || [],
    sessions: backupData.sessions || [],
    auditLogs: backupData.auditLogs || [],
    tasks: backupData.tasks || [],
    opponents: backupData.opponents || [],
    notifications: backupData.notifications || []
  };

  if (backupData.office_settings) {
    const settingsDoc = {
      ...backupData.office_settings,
      id: backupData.office_settings.id || 'office_settings'
    };
    collectionsMap.settings = [settingsDoc];
    collectionsMap.office_settings = [settingsDoc];
  }

  const collectionNames = Object.keys(collectionsMap);
  const BATCH_SIZE = 450;

  // 1. Clear existing mutable collections in Firestore (auditLogs is immutable append-only)
  const deleteOps: Array<{ colName: string; id: string }> = [];
  const existingAuditLogIds = new Set<string>();
  for (const colName of collectionNames) {
    const existing = await getFirestoreDocs<{ id: string }>(colName).catch(() => []);
    for (const docItem of existing) {
      if (docItem.id) {
        if (colName === 'auditLogs') {
          existingAuditLogIds.add(docItem.id);
        } else {
          deleteOps.push({ colName, id: docItem.id });
        }
      }
    }
  }

  for (let i = 0; i < deleteOps.length; i += BATCH_SIZE) {
    const chunk = deleteOps.slice(i, i + BATCH_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.delete(doc(db, op.colName, op.id));
    }
    await batch.commit();
  }

  // 2. Set restored data in Firestore (for immutable auditLogs, only create non-existing IDs)
  const setOps: Array<{ colName: string; id: string; data: any }> = [];
  for (const colName of collectionNames) {
    const items = collectionsMap[colName] || [];
    for (const item of items) {
      if (item && item.id) {
        if (colName === 'auditLogs') {
          if (existingAuditLogIds.has(item.id)) continue;
          const cleanLog = { ...item };
          delete cleanLog.password;
          delete cleanLog.passwordConfirm;
          delete cleanLog.token;
          delete cleanLog.secret;
          setOps.push({ colName, id: item.id, data: sanitizeForFirestore(cleanLog) });
        } else {
          setOps.push({ colName, id: item.id, data: item });
        }
      }
    }
  }

  for (let i = 0; i < setOps.length; i += BATCH_SIZE) {
    const chunk = setOps.slice(i, i + BATCH_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.set(doc(db, op.colName, op.id), op.data);
    }
    await batch.commit();
  }

  // 3. If real estate dataset is included in this backup, restore it as well
  if (backupData.realEstate) {
    await restoreRealEstateBackupBatch(backupData.realEstate);
  }

  // 4. Restore localStorage settings & templates
  if (backupData.settings) {
    Object.entries(backupData.settings).forEach(([k, v]) => {
      if (typeof v === 'string') {
        localStorage.setItem(k, v);
      } else {
        localStorage.setItem(k, JSON.stringify(v));
      }
    });
  }
}

export async function fetchRequestNoticeById(recordId: string): Promise<RequestNoticeRecord | null> {
  if (!recordId) return null;
  try {
    const snap = await getDocFromServer(doc(db, 'requests_notices', recordId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as any) } as RequestNoticeRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `requests_notices/${recordId}`);
    return null;
  }
}

export function normalizeRequestNoticeComparable(value?: string): string {
  if (!value) return '';
  return String(value)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export async function saveRequestNoticeDoc(
  record: RequestNoticeRecord,
  options: { isEdit: boolean }
): Promise<RequestNoticeRecord> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('تعذر الحفظ: لا يوجد اتصال بالإنترنت حالياً. يرجى الاتصال بالشبكة والمحاولة مرة أخرى.');
  }

  if (!record || !record.id || !record.procedureType || !record.tabKey) {
    throw new Error('بيانات السجل غير مكتملة، يرجى التحقق من الحقول الأساسية.');
  }

  const colRef = collection(db, 'requests_notices');
  const docRef = doc(db, 'requests_notices', record.id);
  const normRef = normalizeRequestNoticeComparable(record.referenceNumber);

  // Check duplicates directly against server records before writing
  let existingDocs: RequestNoticeRecord[] = [];
  try {
    const serverSnapshot = await getDocsFromServer(colRef);
    serverSnapshot.forEach((d) => {
      existingDocs.push({ id: d.id, ...(d.data() as any) } as RequestNoticeRecord);
    });
  } catch (readErr: any) {
    const msg = String(readErr?.message || '');
    if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('Failed to get documents from server')) {
      throw new Error('تعذر التحقق من قاعدة البيانات السحابية. يرجى التأكد من الاتصال بالإنترنت والمحاولة مجدداً.');
    }
    throw readErr;
  }

  if (!options.isEdit) {
    const sameId = existingDocs.find((d) => d.id === record.id);
    if (sameId) {
      throw new Error('تم حفظ هذا السجل مسبقاً ولا يمكن تكرار حفظه.');
    }
  }

  const duplicate = existingDocs.find((d) => {
    if (d.id === record.id) return false;
    if (d.procedureType !== record.procedureType) return false;
    const existingRef = normalizeRequestNoticeComparable(d.referenceNumber);
    return normRef !== '' && existingRef === normRef;
  });

  if (duplicate) {
    throw new Error(
      `يوجد سجل مسجل مسبقاً بنفس نوع الإجراء (${record.procedureType}) ورقم القيد (${record.referenceNumber}). لا يمكن تكرار حفظ نفس السجل.`
    );
  }

  const expectedTabMap: Record<RequestNoticeProcedureType, RequestNoticeRecord['tabKey']> = {
    'طلب': 'requests',
    'إعلان': 'announcements',
    'إنذار': 'warnings'
  };
  const canonicalTabKey = expectedTabMap[record.procedureType];
  if (!canonicalTabKey || record.tabKey !== canonicalTabKey) {
    throw new Error('عدم تطابق نوع الإجراء مع القسم المحدد للحفظ.');
  }

  const existingRecordById = existingDocs.find((d) => d.id === record.id);
  if (options.isEdit && existingRecordById && existingRecordById.procedureType !== record.procedureType) {
    throw new Error('لا يمكن تغيير نوع السجل أو نقله بين أقسام الطلبات والإعلانات والإنذارات.');
  }

  const rawAttachments =
    record.attachments !== undefined
      ? record.attachments
      : options.isEdit && existingRecordById?.attachments
      ? existingRecordById.attachments
      : [];

  const sanitizedAttachments = sanitizeRequestNoticeAttachments(
    record.id,
    record.procedureType,
    rawAttachments
  );

  const isRequest = record.procedureType === 'طلب';
  const sanitized = sanitizeForFirestore({
    ...record,
    tabKey: canonicalTabKey,
    referenceNumber: String(record.referenceNumber || '').trim(),
    subject: String(record.subject || '').trim(),
    description: String(record.description || '').trim(),
    notes: String(record.notes || '').trim(),
    linkedEntityId: String(record.linkedEntityId || '').trim(),
    linkedEntityName: String(record.linkedEntityName || '').trim(),
    linkedEntitySubLabel: String(record.linkedEntitySubLabel || '').trim(),
    bailiffDeliveryDate: isRequest ? '' : String(record.bailiffDeliveryDate || ''),
    bailiffOffice: isRequest ? '' : String(record.bailiffOffice || '').trim(),
    bailiffName: isRequest ? '' : String(record.bailiffName || '').trim(),
    serviceAddress: isRequest ? '' : String(record.serviceAddress || '').trim(),
    bailiffStatus: isRequest ? '' : String(record.bailiffStatus || record.status || 'ما زال بقلم المحضرين'),
    submittedAuthority: isRequest ? String(record.submittedAuthority || '').trim() : '',
    submissionDate: isRequest ? String(record.submissionDate || '') : '',
    requestStatus: isRequest ? String(record.requestStatus || record.status || 'قيد الإعداد') : '',
    attachments: sanitizedAttachments
  }) as RequestNoticeRecord;

  try {
    await setDoc(docRef, sanitized, { merge: options.isEdit });

    // Confirm actual server persistence before returning success
    const verifiedSnap = await getDocFromServer(docRef);
    if (!verifiedSnap.exists()) {
      throw new Error('لم يتم تأكيد وجود السجل في قاعدة البيانات بعد الحفظ.');
    }
    const savedRecord = { id: verifiedSnap.id, ...(verifiedSnap.data() as any) } as RequestNoticeRecord;

    // Keep metadata snapshots on linked agenda tickets consistent when editing parent record
    if (options.isEdit) {
      try {
        const ticketsSnap = await getDocsFromServer(
          query(collection(db, 'agenda_tickets'), where('recordId', '==', savedRecord.id))
        );
        if (!ticketsSnap.empty) {
          const batch = writeBatch(db);
          ticketsSnap.forEach((ticketDoc) => {
            batch.set(
              ticketDoc.ref,
              sanitizeForFirestore({
                referenceNumber: savedRecord.referenceNumber,
                linkedEntityType: savedRecord.linkedEntityType || '',
                linkedEntityId: savedRecord.linkedEntityId || '',
                linkedEntityName: savedRecord.linkedEntityName || '',
                linkedEntitySubLabel: savedRecord.linkedEntitySubLabel || '',
                updatedAt: savedRecord.updatedAt || new Date().toISOString()
              }),
              { merge: true }
            );
          });
          await batch.commit();
        }
      } catch (syncErr) {
        console.warn('Warning syncing linked agenda ticket snapshots after record edit:', syncErr);
      }
    }

    return savedRecord;
  } catch (error: any) {
    handleFirestoreError(error, options.isEdit ? OperationType.UPDATE : OperationType.CREATE, `requests_notices/${record.id}`);
    throw error;
  }
}

export function sanitizeRequestNoticeAttachments(
  recordId: string,
  procedureType: RequestNoticeProcedureType,
  attachments?: RequestNoticeAttachment[]
): RequestNoticeAttachment[] {
  if (procedureType === 'إعلان' || !Array.isArray(attachments)) {
    return [];
  }
  const seen = new Set<string>();
  const cleaned: RequestNoticeAttachment[] = [];

  for (const item of attachments) {
    if (!item || !item.id || seen.has(item.id)) continue;
    const url = String(item.downloadURL || item.fileUrl || '').trim();
    if (!url || url === '#') continue;
    // Strict isolation: reject attachments belonging to another recordId or another procedureType
    if (item.recordId && item.recordId !== recordId) continue;
    if (item.procedureType && item.procedureType !== procedureType) continue;

    seen.add(item.id);
    cleaned.push({
      ...item,
      recordId,
      procedureType,
      fileUrl: url,
      downloadURL: url
    });
  }

  return cleaned;
}

export async function saveRequestNoticeAttachmentsDoc(params: {
  recordId: string;
  procedureType: 'طلب' | 'إنذار';
  attachments: RequestNoticeAttachment[];
  updatedById?: string;
  updatedByName?: string;
}): Promise<RequestNoticeRecord> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('تعذر حفظ المستندات: لا يوجد اتصال بالإنترنت حالياً.');
  }
  if (!params.recordId || (params.procedureType !== 'طلب' && params.procedureType !== 'إنذار')) {
    throw new Error('معرّف السجل أو نوع الإجراء غير صالح لحفظ المستندات.');
  }

  const docRef = doc(db, 'requests_notices', params.recordId);

  let serverSnap;
  try {
    serverSnap = await getDocFromServer(docRef);
  } catch (readErr: any) {
    throw new Error('تعذر الوصول إلى سجل قاعدة البيانات للتحقق قبل حفظ المستندات.');
  }

  if (!serverSnap.exists()) {
    throw new Error('السجل غير موجود في قاعدة البيانات. يرجى حفظ السجل أولاً.');
  }

  const existingData = serverSnap.data() as RequestNoticeRecord;
  if (existingData.procedureType !== params.procedureType) {
    throw new Error('تعذر الحفظ: عدم تطابق نوع الإجراء مع السجل المحفوظ في قاعدة البيانات.');
  }

  const sanitizedAttachments = sanitizeRequestNoticeAttachments(
    params.recordId,
    params.procedureType,
    params.attachments
  );

  const nowIso = new Date().toISOString();
  const patch = sanitizeForFirestore({
    attachments: sanitizedAttachments,
    updatedAt: nowIso,
    updatedById: params.updatedById || existingData.updatedById || '',
    updatedByName: params.updatedByName || existingData.updatedByName || ''
  });

  try {
    await setDoc(docRef, patch, { merge: true });

    const verifiedSnap = await getDocFromServer(docRef);
    if (!verifiedSnap.exists()) {
      throw new Error('لم يتم تأكيد تحديث المستندات في قاعدة البيانات.');
    }

    const verifiedData = { id: verifiedSnap.id, ...(verifiedSnap.data() as any) } as RequestNoticeRecord;
    const savedIds = new Set((verifiedData.attachments || []).map((a) => a.id));
    for (const expected of sanitizedAttachments) {
      if (!savedIds.has(expected.id)) {
        throw new Error('لم يتم التحقق من حفظ جميع روابط المستندات في قاعدة البيانات.');
      }
    }

    return verifiedData;
  } catch (error: any) {
    handleFirestoreError(error, OperationType.UPDATE, `requests_notices/${params.recordId}`);
    throw error;
  }
}

export interface DeleteRequestNoticeResult {
  deletedRecordId: string;
  deletedAgendaTicketIds: string[];
  deletedRecord: RequestNoticeRecord;
}

export async function deleteRequestNoticeDoc(params: {
  recordId: string;
  expectedProcedureType?: RequestNoticeProcedureType;
}): Promise<DeleteRequestNoticeResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('تعذر حذف السجل: لا يوجد اتصال بالإنترنت حالياً.');
  }

  const trimmedId = String(params.recordId || '').trim();
  if (!trimmedId) {
    throw new Error('معرّف السجل غير مكتمل أو غير صالح.');
  }

  const docRef = doc(db, 'requests_notices', trimmedId);
  let serverSnap;
  try {
    serverSnap = await getDocFromServer(docRef);
  } catch (readErr: any) {
    const msg = String(readErr?.message || '');
    if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('Failed to get')) {
      throw new Error('تعذر التحقق من السجل في قاعدة البيانات السحابية. يرجى التأكد من الاتصال بالإنترنت.');
    }
    throw readErr;
  }

  if (!serverSnap.exists()) {
    throw new Error('السجل غير موجود أو تم حذفه مسبقاً.');
  }

  const existingRecord = { id: serverSnap.id, ...(serverSnap.data() as any) } as RequestNoticeRecord;
  if (params.expectedProcedureType && existingRecord.procedureType !== params.expectedProcedureType) {
    throw new Error('تعذر حذف السجل لعدم تطابق نوع الإجراء مع السجل المحدد.');
  }

  // Strictly locate only agenda_tickets whose recordId equals this exact deleted recordId
  const deletedAgendaTicketIds: string[] = [];
  let childTicketDocs: Array<{ id: string; ref: ReturnType<typeof doc> }> = [];
  try {
    const linkedTicketsQuery = query(
      collection(db, 'agenda_tickets'),
      where('recordId', '==', trimmedId)
    );
    const ticketsSnap = await getDocsFromServer(linkedTicketsQuery);
    ticketsSnap.forEach((d) => {
      const data = d.data() as any;
      if (data && data.recordId === trimmedId) {
        childTicketDocs.push({ id: d.id, ref: d.ref });
      }
    });
  } catch (ticketsErr: any) {
    handleFirestoreError(ticketsErr, OperationType.LIST, `agenda_tickets?recordId=${trimmedId}`);
    throw ticketsErr;
  }

  // Delete strictly scoped child agenda_tickets first so no orphaned agenda entries remain
  for (const childTicket of childTicketDocs) {
    try {
      await deleteDoc(childTicket.ref);
      deletedAgendaTicketIds.push(childTicket.id);
    } catch (childErr: any) {
      handleFirestoreError(childErr, OperationType.DELETE, `agenda_tickets/${childTicket.id}`);
      throw childErr;
    }
  }

  // Delete the specific RequestNoticeRecord document itself (without touching any other records/files)
  try {
    await deleteDoc(docRef);
    const verifySnap = await getDocFromServer(docRef);
    if (verifySnap.exists()) {
      throw new Error('لم يتم تأكيد حذف السجل من قاعدة البيانات.');
    }
    return {
      deletedRecordId: trimmedId,
      deletedAgendaTicketIds,
      deletedRecord: existingRecord
    };
  } catch (error: any) {
    handleFirestoreError(error, OperationType.DELETE, `requests_notices/${trimmedId}`);
    throw error;
  }
}

const VALID_AGENDA_TICKET_STATUSES: AgendaTicketStatus[] = ['قيد المتابعة', 'تم التنفيذ', 'تم الإلغاء'];

export async function saveAgendaTicketDoc(
  ticket: AgendaTicket,
  options: { isEdit: boolean }
): Promise<AgendaTicket> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('تعذر حفظ تذكرة الأجندة: لا يوجد اتصال بالإنترنت حالياً.');
  }

  if (!ticket || !ticket.id || !ticket.recordId) {
    throw new Error('بيانات تذكرة الأجندة غير مكتملة (معرّف التذكرة أو معرّف السجل الأصلي مفقود).');
  }

  const trimmedTitle = String(ticket.title || '').trim();
  const trimmedDate = String(ticket.followUpDate || '').trim();
  if (!trimmedTitle) {
    throw new Error('يرجى إدخال عنوان تذكرة الأجندة.');
  }
  if (!trimmedDate) {
    throw new Error('يرجى تحديد تاريخ المتابعة لتذكرة الأجندة.');
  }
  if (!VALID_AGENDA_TICKET_STATUSES.includes(ticket.status)) {
    throw new Error('حالة تذكرة الأجندة غير صالحة.');
  }

  // 1. Verify parent RequestNoticeRecord exists on server and matches procedureType
  const parentRef = doc(db, 'requests_notices', ticket.recordId);
  let parentSnap;
  try {
    parentSnap = await getDocFromServer(parentRef);
  } catch (readErr: any) {
    const msg = String(readErr?.message || '');
    if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('Failed to get')) {
      throw new Error('تعذر التحقق من السجل الأصلي في قاعدة البيانات السحابية. يرجى التأكد من الاتصال بالإنترنت.');
    }
    throw readErr;
  }

  if (!parentSnap.exists()) {
    throw new Error('السجل الأصلي المرتبط بالتذكرة غير موجود في قاعدة البيانات. يرجى حفظ السجل أولاً.');
  }

  const parentRecord = { id: parentSnap.id, ...(parentSnap.data() as any) } as RequestNoticeRecord;
  if (parentRecord.procedureType !== ticket.procedureType || parentRecord.tabKey !== ticket.tabKey) {
    throw new Error('لا يمكن ربط تذكرة الأجندة بنوع إجراء مختلف عن السجل الأصلي.');
  }

  // 2. Verify no duplicates or cross-record transfer
  const ticketRef = doc(db, 'agenda_tickets', ticket.id);
  const existingByIdSnap = await getDocFromServer(ticketRef);

  if (options.isEdit) {
    if (!existingByIdSnap.exists()) {
      throw new Error('تذكرة الأجندة المطلوب تعديلها غير موجودة في قاعدة البيانات.');
    }
    const existingData = existingByIdSnap.data() as AgendaTicket;
    if (existingData.recordId !== ticket.recordId || existingData.procedureType !== parentRecord.procedureType) {
      throw new Error('لا يمكن نقل تذكرة الأجندة إلى سجل آخر أو تغيير نوع الإجراء المرتبط بها.');
    }
  } else if (existingByIdSnap.exists()) {
    throw new Error('تم حفظ هذه التذكرة مسبقاً ولا يمكن تكرار حفظها.');
  }

  const sameRecordTicketsSnap = await getDocsFromServer(
    query(collection(db, 'agenda_tickets'), where('recordId', '==', parentRecord.id))
  );
  const normNewTitle = normalizeRequestNoticeComparable(trimmedTitle);
  const normNewDate = normalizeRequestNoticeComparable(trimmedDate);

  let hasDuplicate = false;
  sameRecordTicketsSnap.forEach((d) => {
    if (d.id === ticket.id) return;
    const item = d.data() as AgendaTicket;
    if (
      normalizeRequestNoticeComparable(item.title) === normNewTitle &&
      normalizeRequestNoticeComparable(item.followUpDate) === normNewDate
    ) {
      hasDuplicate = true;
    }
  });

  if (hasDuplicate) {
    throw new Error(
      `توجد تذكرة متابعة مسجلة مسبقاً لهذا ${parentRecord.procedureType} بنفس العنوان وتاريخ المتابعة (${trimmedDate}). لا يمكن تكرار التذكرة.`
    );
  }

  const nowIso = new Date().toISOString();
  const prevExisting = existingByIdSnap.exists() ? (existingByIdSnap.data() as AgendaTicket) : null;

  const executedAt =
    ticket.status === 'تم التنفيذ'
      ? ticket.executedAt || prevExisting?.executedAt || nowIso
      : prevExisting?.executedAt || '';
  const cancelledAt =
    ticket.status === 'تم الإلغاء'
      ? ticket.cancelledAt || prevExisting?.cancelledAt || nowIso
      : prevExisting?.cancelledAt || '';

  const isRequestTicket = parentRecord.procedureType === 'طلب';
  const rawWorkCompleted = isRequestTicket ? String(ticket.workCompleted || '').trim() : '';
  const rawReceiptStatus = !isRequestTicket ? String(ticket.receiptStatus || '').trim() : '';
  if (rawReceiptStatus && rawReceiptStatus !== 'تم الاستلام' && rawReceiptStatus !== 'لم يتم الاستلام') {
    throw new Error('حالة الاستلام المحددة للتذكرة غير صالحة.');
  }
  const rawAnnouncementResult =
    !isRequestTicket && rawReceiptStatus === 'تم الاستلام'
      ? String(ticket.announcementResult || '').trim()
      : '';
  if (
    rawAnnouncementResult &&
    rawAnnouncementResult !== 'تم الإعلان' &&
    rawAnnouncementResult !== 'لم يتم الإعلان'
  ) {
    throw new Error('نتيجة الإعلان المحددة للتذكرة غير صالحة.');
  }
  const rawFollowUpNotes = String(ticket.followUpNotes || '').trim();

  const sanitizedTicket = sanitizeForFirestore({
    ...ticket,
    recordId: parentRecord.id,
    tabKey: parentRecord.tabKey,
    procedureType: parentRecord.procedureType,
    referenceNumber: String(parentRecord.referenceNumber || ticket.referenceNumber || '').trim(),
    linkedEntityType: parentRecord.linkedEntityType || '',
    linkedEntityId: parentRecord.linkedEntityId || '',
    linkedEntityName: parentRecord.linkedEntityName || '',
    linkedEntitySubLabel: parentRecord.linkedEntitySubLabel || '',
    title: trimmedTitle,
    followUpDate: trimmedDate,
    followUpDetails: String(ticket.followUpDetails || '').trim(),
    status: ticket.status,
    workCompleted: rawWorkCompleted,
    receiptStatus: rawReceiptStatus,
    announcementResult: rawAnnouncementResult,
    followUpNotes: rawFollowUpNotes,
    executedAt,
    cancelledAt,
    createdAt: prevExisting?.createdAt || ticket.createdAt || nowIso,
    updatedAt: nowIso
  }) as AgendaTicket;

  try {
    await setDoc(ticketRef, sanitizedTicket, { merge: options.isEdit });

    const verifiedSnap = await getDocFromServer(ticketRef);
    if (!verifiedSnap.exists()) {
      throw new Error('لم يتم تأكيد حفظ تذكرة الأجندة في قاعدة البيانات.');
    }

    return { id: verifiedSnap.id, ...(verifiedSnap.data() as any) } as AgendaTicket;
  } catch (error: any) {
    handleFirestoreError(
      error,
      options.isEdit ? OperationType.UPDATE : OperationType.CREATE,
      `agenda_tickets/${ticket.id}`
    );
    throw error;
  }
}

export async function updateAgendaTicketStatusDoc(params: {
  ticketId: string;
  recordId: string;
  status: AgendaTicketStatus;
  updatedById?: string;
  updatedByName?: string;
}): Promise<AgendaTicket> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('تعذر تحديث حالة التذكرة: لا يوجد اتصال بالإنترنت حالياً.');
  }
  if (!params.ticketId || !params.recordId || !VALID_AGENDA_TICKET_STATUSES.includes(params.status)) {
    throw new Error('بيانات تحديث حالة تذكرة الأجندة غير صالحة.');
  }

  const ticketRef = doc(db, 'agenda_tickets', params.ticketId);
  const serverSnap = await getDocFromServer(ticketRef);

  if (!serverSnap.exists()) {
    throw new Error('تذكرة الأجندة غير موجودة في قاعدة البيانات.');
  }

  const existing = { id: serverSnap.id, ...(serverSnap.data() as any) } as AgendaTicket;
  if (existing.recordId !== params.recordId) {
    throw new Error('لا يمكن تحديث التذكرة لعدم تطابقها مع معرّف السجل الأصلي.');
  }

  const nowIso = new Date().toISOString();
  const patch = sanitizeForFirestore({
    status: params.status,
    executedAt: params.status === 'تم التنفيذ' ? existing.executedAt || nowIso : existing.executedAt || '',
    cancelledAt: params.status === 'تم الإلغاء' ? existing.cancelledAt || nowIso : existing.cancelledAt || '',
    updatedAt: nowIso,
    updatedById: params.updatedById || existing.updatedById || '',
    updatedByName: params.updatedByName || existing.updatedByName || ''
  });

  try {
    await setDoc(ticketRef, patch, { merge: true });
    const verifiedSnap = await getDocFromServer(ticketRef);
    if (!verifiedSnap.exists()) {
      throw new Error('لم يتم تأكيد تحديث حالة التذكرة في قاعدة البيانات.');
    }
    return { id: verifiedSnap.id, ...(verifiedSnap.data() as any) } as AgendaTicket;
  } catch (error: any) {
    handleFirestoreError(error, OperationType.UPDATE, `agenda_tickets/${params.ticketId}`);
    throw error;
  }
}

export async function deleteAgendaTicketDoc(params: {
  ticketId: string;
  recordId: string;
}): Promise<string> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('تعذر حذف تذكرة المتابعة: لا يوجد اتصال بالإنترنت حالياً.');
  }
  if (!params.ticketId || !params.recordId) {
    throw new Error('معرّف تذكرة المتابعة أو السجل الأصلي غير مكتمل.');
  }

  const ticketRef = doc(db, 'agenda_tickets', params.ticketId);
  let serverSnap;
  try {
    serverSnap = await getDocFromServer(ticketRef);
  } catch (readErr: any) {
    const msg = String(readErr?.message || '');
    if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('Failed to get')) {
      throw new Error('تعذر التحقق من التذكرة في قاعدة البيانات السحابية. يرجى التأكد من الاتصال بالإنترنت.');
    }
    throw readErr;
  }

  if (!serverSnap.exists()) {
    throw new Error('تذكرة المتابعة غير موجودة أو تم حذفها مسبقاً.');
  }

  const existing = { id: serverSnap.id, ...(serverSnap.data() as any) } as AgendaTicket;
  if (existing.recordId !== params.recordId) {
    throw new Error('تعذر حذف التذكرة لعدم تطابقها مع معرّف السجل الأصلي.');
  }

  try {
    await deleteDoc(ticketRef);
    const verifySnap = await getDocFromServer(ticketRef);
    if (verifySnap.exists()) {
      throw new Error('لم يتم تأكيد حذف تذكرة المتابعة من قاعدة البيانات.');
    }
    return params.ticketId;
  } catch (error: any) {
    handleFirestoreError(error, OperationType.DELETE, `agenda_tickets/${params.ticketId}`);
    throw error;
  }
}

const VALID_SERVICE_TICKET_CATEGORIES: ServiceTicketTypeOption[] = [
  'حجز شهر عقاري',
  'حجز موعد',
  'حجز سجل تجاري',
  'أخرى'
];

const VALID_SERVICE_TICKET_STATUSES: ServiceTicketStatus[] = [
  'جديدة',
  'قيد التنفيذ',
  'تم الحجز',
  'تم التنفيذ',
  'مؤجلة',
  'تم التأجيل',
  'ملغاة'
];

export function sanitizeServiceTicketAttachments(
  ticketId: string,
  attachments?: ServiceTicketAttachment[]
): ServiceTicketAttachment[] {
  if (!Array.isArray(attachments)) return [];
  const seen = new Set<string>();
  const cleaned: ServiceTicketAttachment[] = [];

  for (const item of attachments) {
    if (!item || !item.id || seen.has(item.id)) continue;
    const url = String(item.downloadURL || item.fileUrl || '').trim();
    if (!url || url === '#') continue;
    if (item.ticketId && item.ticketId !== ticketId) continue;

    seen.add(item.id);
    cleaned.push({
      ...item,
      ticketId,
      fileUrl: url,
      downloadURL: url
    });
  }

  return cleaned;
}

export function generateNextServiceTicketNumber(existingTickets: ServiceTicket[] = []): string {
  let maxSeq = 0;
  for (const ticket of existingTickets) {
    const raw = normalizeRequestNoticeComparable(ticket.ticketNumber);
    const match = raw.match(/(\d+)\s*$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (Number.isFinite(num) && num > maxSeq) {
        maxSeq = num;
      }
    }
  }
  const nextSeq = maxSeq + 1;
  return `TK-${String(nextSeq).padStart(4, '0')}`;
}

export async function saveServiceTicketDoc(
  ticket: ServiceTicket,
  options: { isEdit: boolean }
): Promise<ServiceTicket> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('تعذر حفظ التذكرة: لا يوجد اتصال بالإنترنت حالياً. يرجى الاتصال بالشبكة والمحاولة مرة أخرى.');
  }

  if (
    !ticket ||
    !ticket.id ||
    !String(ticket.ticketNumber || '').trim() ||
    !String(ticket.title || '').trim() ||
    !VALID_SERVICE_TICKET_CATEGORIES.includes(ticket.ticketTypeCategory) ||
    !VALID_SERVICE_TICKET_STATUSES.includes(ticket.status)
  ) {
    throw new Error('بيانات التذكرة غير مكتملة أو غير صالحة، يرجى التحقق من الحقول الأساسية.');
  }

  const colRef = collection(db, 'service_tickets');
  const docRef = doc(db, 'service_tickets', ticket.id);
  const normTicketNumber = normalizeRequestNoticeComparable(ticket.ticketNumber);

  let existingDocs: ServiceTicket[] = [];
  try {
    const serverSnapshot = await getDocsFromServer(colRef);
    serverSnapshot.forEach((d) => {
      existingDocs.push({ id: d.id, ...(d.data() as any) } as ServiceTicket);
    });
  } catch (readErr: any) {
    const msg = String(readErr?.message || '');
    if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('Failed to get documents from server')) {
      throw new Error('تعذر التحقق من قاعدة البيانات السحابية. يرجى التأكد من الاتصال بالإنترنت والمحاولة مجدداً.');
    }
    throw readErr;
  }

  if (!options.isEdit) {
    const sameId = existingDocs.find((d) => d.id === ticket.id);
    if (sameId) {
      throw new Error('تم حفظ هذه التذكرة مسبقاً ولا يمكن تكرار حفظها.');
    }
  }

  const duplicateNumber = existingDocs.find((d) => {
    if (d.id === ticket.id) return false;
    return normalizeRequestNoticeComparable(d.ticketNumber) === normTicketNumber;
  });

  if (duplicateNumber) {
    throw new Error(`رقم التذكرة (${ticket.ticketNumber}) مستخدم مسبقاً لتذكرة أخرى. يرجى استخدام رقم مستقل.`);
  }

  const existingById = existingDocs.find((d) => d.id === ticket.id);
  const rawAttachments =
    ticket.attachments !== undefined
      ? ticket.attachments
      : options.isEdit && existingById?.attachments
      ? existingById.attachments
      : [];

  const sanitizedAttachments = sanitizeServiceTicketAttachments(ticket.id, rawAttachments);

  const resolvedCustomType =
    ticket.ticketTypeCategory === 'أخرى'
      ? String(ticket.customTicketType || ticket.ticketType || '').trim()
      : '';
  const resolvedTicketType =
    ticket.ticketTypeCategory === 'أخرى'
      ? resolvedCustomType
      : ticket.ticketTypeCategory;

  if (!resolvedTicketType) {
    throw new Error('يرجى تحديد نوع التذكرة عند اختيار "أخرى".');
  }

  const normalizedLinkedType =
    ticket.linkedEntityType === 'case' ||
    ticket.linkedEntityType === 'client' ||
    ticket.linkedEntityType === 'company'
      ? ticket.linkedEntityType
      : '';

  const rawPostponementHistory =
    ticket.postponementHistory !== undefined
      ? ticket.postponementHistory
      : options.isEdit && existingById?.postponementHistory
      ? existingById.postponementHistory
      : [];
  const sanitizedPostponementHistory = sanitizeServiceTicketPostponementHistory(rawPostponementHistory);

  const resolvedExecutedDate =
    ticket.executedDate !== undefined
      ? normalizeServiceTicketDate(ticket.executedDate)
      : options.isEdit && existingById?.executedDate
      ? normalizeServiceTicketDate(existingById.executedDate)
      : '';
  const resolvedExecutedAt =
    ticket.executedAt !== undefined
      ? String(ticket.executedAt || '').trim()
      : options.isEdit && existingById?.executedAt
      ? String(existingById.executedAt || '').trim()
      : '';
  const resolvedPreviousExecutionDate =
    ticket.previousExecutionDate !== undefined
      ? normalizeServiceTicketDate(ticket.previousExecutionDate)
      : options.isEdit && existingById?.previousExecutionDate
      ? normalizeServiceTicketDate(existingById.previousExecutionDate)
      : '';

  const sanitized = sanitizeForFirestore({
    ...ticket,
    ticketNumber: String(ticket.ticketNumber || '').trim(),
    ticketTypeCategory: ticket.ticketTypeCategory,
    ticketType: resolvedTicketType,
    customTicketType: resolvedCustomType,
    title: String(ticket.title || '').trim(),
    linkedEntityType: normalizedLinkedType,
    linkedEntityId: normalizedLinkedType ? String(ticket.linkedEntityId || '').trim() : '',
    linkedEntityName: normalizedLinkedType ? String(ticket.linkedEntityName || '').trim() : '',
    linkedEntitySubLabel: normalizedLinkedType ? String(ticket.linkedEntitySubLabel || '').trim() : '',
    executionDate: normalizeServiceTicketDate(ticket.executionDate),
    executionTime: String(ticket.executionTime || '').trim(),
    executedDate: resolvedExecutedDate,
    executedAt: resolvedExecutedAt,
    previousExecutionDate: resolvedPreviousExecutionDate,
    postponementHistory: sanitizedPostponementHistory,
    competentAuthority: String(ticket.competentAuthority || '').trim(),
    details: String(ticket.details || '').trim(),
    assigneeId: String(ticket.assigneeId || '').trim(),
    assigneeName: String(ticket.assigneeName || '').trim(),
    assigneeTitle: String(ticket.assigneeTitle || '').trim(),
    status: ticket.status,
    notes: String(ticket.notes || '').trim(),
    attachments: sanitizedAttachments
  }) as ServiceTicket;

  try {
    await setDoc(docRef, sanitized, { merge: options.isEdit });

    const verifiedSnap = await getDocFromServer(docRef);
    if (!verifiedSnap.exists()) {
      throw new Error('لم يتم تأكيد وجود التذكرة في قاعدة البيانات بعد الحفظ.');
    }

    return { id: verifiedSnap.id, ...(verifiedSnap.data() as any) } as ServiceTicket;
  } catch (error: any) {
    handleFirestoreError(error, options.isEdit ? OperationType.UPDATE : OperationType.CREATE, `service_tickets/${ticket.id}`);
    throw error;
  }
}

export async function fetchServiceTicketById(ticketId: string): Promise<ServiceTicket | null> {
  if (!ticketId) return null;
  const docRef = doc(db, 'service_tickets', ticketId);
  try {
    const serverSnap = await getDocFromServer(docRef);
    if (serverSnap.exists()) {
      return { id: serverSnap.id, ...(serverSnap.data() as any) } as ServiceTicket;
    }
  } catch {
    // Fallback to local cache below if offline or transient server fetch issue
  }
  try {
    const cacheSnap = await getDoc(docRef);
    if (cacheSnap.exists()) {
      return { id: cacheSnap.id, ...(cacheSnap.data() as any) } as ServiceTicket;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function deleteServiceTicketDoc(ticketId: string): Promise<string> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('تعذر حذف التذكرة: لا يوجد اتصال بالإنترنت حالياً.');
  }
  if (!ticketId || !String(ticketId).trim()) {
    throw new Error('معرّف التذكرة غير مكتمل أو غير صالح.');
  }

  const docRef = doc(db, 'service_tickets', ticketId);
  let serverSnap;
  try {
    serverSnap = await getDocFromServer(docRef);
  } catch (readErr: any) {
    const msg = String(readErr?.message || '');
    if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('Failed to get')) {
      throw new Error('تعذر التحقق من التذكرة في قاعدة البيانات السحابية. يرجى التأكد من الاتصال بالإنترنت.');
    }
    throw readErr;
  }

  if (!serverSnap.exists()) {
    throw new Error('التذكرة غير موجودة أو تم حذفها مسبقاً.');
  }

  try {
    await deleteDoc(docRef);
    const verifySnap = await getDocFromServer(docRef);
    if (verifySnap.exists()) {
      throw new Error('لم يتم تأكيد حذف التذكرة من قاعدة البيانات.');
    }
    return ticketId;
  } catch (error: any) {
    handleFirestoreError(error, OperationType.DELETE, `service_tickets/${ticketId}`);
    throw error;
  }
}

