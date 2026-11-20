import { getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';

export const FIREBASE_CONFIG = {
  projectId: 'round-inkwell-p83d0',
  appId: '1:238392930916:web:daa3dbdeace225c9ffa571',
  apiKey: 'AIzaSyAcT6gV_qyLx6dAUSvgz64v_4724unOoQ0',
  authDomain: 'round-inkwell-p83d0.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-ebcc70b1-8300-4bd9-bf3d-bd1f1f47d524',
  storageBucket: 'round-inkwell-p83d0.firebasestorage.app',
  messagingSenderId: '238392930916',
};

const app = getApps().length > 0 ? getApps()[0] : initializeApp(FIREBASE_CONFIG);

export const db = getFirestore(app, FIREBASE_CONFIG.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    uid: auth.currentUser?.uid || null,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      return false;
    }
    return true;
  }
}
