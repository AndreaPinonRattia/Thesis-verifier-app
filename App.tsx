import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Dimensions,
  Platform,
  StatusBar,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Resolver } from 'did-resolver';
import { getResolver } from 'ethr-did-resolver';
import {
  verifyOfflinePresentation,
  MalformedPayloadError,
  UntrustedIssuerError,
} from 'offline-verification-lib';
import { initDB, hasTokenBeenUsed, markTokenAsUsed } from './db';

const INFURA_PROJECT_ID = '4461246af0b04d7788f3070bbc17c71b';
const TRUSTED_ISSUER_DID = 'did:ethr:0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const CACHE_KEY = 'trusted_issuers_cache';

const { width: SCREEN_W } = Dimensions.get('window');
const FRAME_SIZE = Math.round(SCREEN_W * 0.82);
// Platform-specific top inset to avoid status bar overlap.
const SAFE_TOP = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 44;

type Status = 'idle' | 'verifying' | 'valid' | 'used' | 'invalid';

export default function App() {
  const [status, setStatus] = useState<Status>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [isReady, setIsReady] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const processingRef = useRef(false);

  // Online phase: resolve the issuer's DID document and cache it for offline use.
  // The SQLite database is also initialised here so it is ready before scanning.
  useEffect(() => {
    const init = async () => {
      await initDB();
      try {
        const onlineResolver = new Resolver(
          getResolver({ infuraProjectId: INFURA_PROJECT_ID })
        );
        const result = await onlineResolver.resolve(TRUSTED_ISSUER_DID);
        if (result.didDocument) {
          const current = JSON.parse(
            (await AsyncStorage.getItem(CACHE_KEY)) ?? '{}'
          );
          current[TRUSTED_ISSUER_DID] = result.didDocument;
          await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(current));
          console.log('Trust registry synced from Ethereum.');
        }
      } catch {
        console.warn('Offline at startup — relying on existing cache.');
      } finally {
        setIsReady(true);
      }
    };
    init();
  }, []);

  // Offline phase: verify the scanned QR against the local DID cache.
  const handleBarCodeScanned = async ({ data }: { data: string }) => {
    if (processingRef.current) return;
    processingRef.current = true;
    setStatus('verifying');

    try {
      const url = new URL(data);
      const hashIndex = data.indexOf('#');
      const fragment = hashIndex >= 0 ? data.slice(hashIndex + 1) : '';
      const hashParams = new URLSearchParams(fragment);
      const payload =
        url.searchParams.get('payload') ?? hashParams.get('payload');

      if (!payload) {
        throw new MalformedPayloadError(
          'Data integrity failed: The QR code does not contain a valid cryptographic payload.'
        );
      }

      // Single-use enforcement: reject tokens that have already granted access.
      if (await hasTokenBeenUsed(payload)) {
        setStatus('used');
        return;
      }

      const cached: Record<string, unknown> = JSON.parse(
        (await AsyncStorage.getItem(CACHE_KEY)) ?? '{}'
      );

      // Resolver that reads DID documents from the local cache only.
      const offlineResolver = new Resolver({
        ethr: async (did: string) => {
          const doc = cached[did];
          if (!doc) {
            throw new UntrustedIssuerError(
              'The Issuer DID is not in the trusted entity registry. Validation aborted.'
            );
          }
          return {
            didResolutionMetadata: {},
            didDocumentMetadata: {},
            didDocument: doc as any,
          };
        },
      });

      await verifyOfflinePresentation(payload, offlineResolver);

      // Persist the token hash only after cryptographic verification succeeds.
      await markTokenAsUsed(payload);
      setStatus('valid');
    } catch (error: any) {
      setStatus('invalid');
      setErrorMessage(error.message ?? 'An unknown cryptographic error occurred.');
    }
  };

  const reset = () => {
    setStatus('idle');
    setErrorMessage('');
    processingRef.current = false;
  };

  if (!permission) {
    return <View style={styles.center} />;
  }

  if (!permission.granted) {
    return (
      <View style={styles.center}>
        <Text style={styles.permissionText}>
          Camera access is required to scan QR codes.
        </Text>
        <TouchableOpacity style={styles.btn} onPress={requestPermission}>
          <Text style={styles.btnText}>Grant Permission</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!isReady) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#333" />
        <Text style={styles.loadingTitle}>Loading System...</Text>
        <Text style={styles.loadingSubtitle}>
          Syncing Trust Registry with Ethereum Blockchain.
        </Text>
      </View>
    );
  }

  if (status === 'verifying') {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#333" />
        <Text style={styles.loadingTitle}>Verifying Cryptography...</Text>
        <Text style={styles.loadingSubtitle}>
          Checking signatures and hashes locally.
        </Text>
      </View>
    );
  }

  if (status === 'valid') {
    return (
      <View style={[styles.resultScreen, { backgroundColor: '#4CAF50' }]}>
        <Text style={styles.resultIcon}>✅</Text>
        <Text style={styles.resultTitle}>ENTRY GRANTED</Text>
        <Text style={styles.resultSubtitle}>
          Ticket is Authentic & Valid
        </Text>
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: 'white' }]}
          onPress={reset}
        >
          <Text style={[styles.btnText, { color: '#4CAF50' }]}>Scan New QR</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (status === 'used') {
    return (
      <View style={[styles.resultScreen, { backgroundColor: '#FF9800' }]}>
        <Text style={styles.resultIcon}>⛔</Text>
        <Text style={styles.resultTitle}>ACCESS DENIED</Text>
        <Text style={styles.resultSubtitle}>
          Already Scanned: This ticket has already been used at this entrance.
        </Text>
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: 'white' }]}
          onPress={reset}
        >
          <Text style={[styles.btnText, { color: '#FF9800' }]}>Scan New QR</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (status === 'invalid') {
    return (
      <View style={[styles.resultScreen, { backgroundColor: '#F44336' }]}>
        <Text style={styles.resultIcon}>❌</Text>
        <Text style={styles.resultTitle}>ACCESS DENIED</Text>
        <Text style={styles.resultSubtitle}>{errorMessage}</Text>
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: 'white' }]}
          onPress={reset}
        >
          <Text style={[styles.btnText, { color: '#F44336' }]}>Try Again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // idle — scanner
  return (
    <View style={{ flex: 1 }}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        onBarcodeScanned={handleBarCodeScanned}
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
      />
      <View style={styles.scanOverlay} pointerEvents="none">
        <Text style={styles.scanTitle}>Ticket Verifier</Text>
        <View style={styles.scanFrame} />
        <Text style={styles.scanHint}>Point at the attendee's QR code</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    paddingTop: SAFE_TOP + 24,
    backgroundColor: '#fff',
  },
  permissionText: {
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 20,
    color: '#333',
  },
  loadingTitle: {
    fontSize: 20,
    fontWeight: '600',
    marginTop: 20,
    color: '#333',
  },
  loadingSubtitle: {
    fontSize: 14,
    marginTop: 8,
    color: '#666',
    textAlign: 'center',
  },
  btn: {
    marginTop: 24,
    paddingHorizontal: 28,
    paddingVertical: 14,
    backgroundColor: '#333',
    borderRadius: 10,
  },
  btnText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  resultScreen: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    paddingTop: SAFE_TOP + 24,
  },
  resultIcon: {
    fontSize: 80,
  },
  resultTitle: {
    fontSize: 34,
    fontWeight: '800',
    color: 'white',
    marginTop: 16,
    textAlign: 'center',
  },
  resultSubtitle: {
    fontSize: 16,
    color: 'rgba(255,255,255,0.9)',
    marginTop: 12,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  scanOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 80,
  },
  scanTitle: {
    color: 'white',
    fontSize: 22,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  scanFrame: {
    width: FRAME_SIZE,
    height: FRAME_SIZE,
    borderWidth: 3,
    borderColor: 'white',
    borderRadius: 20,
    backgroundColor: 'transparent',
  },
  scanHint: {
    color: 'white',
    fontSize: 16,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
});
