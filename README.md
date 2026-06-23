# Verifier Mobile Application

## Project Overview

This application is part of a decentralized identity verification system designed to perform secure, offline authentication using Self-Sovereign Identity (SSI) principles.

The system solves a critical limitation in standard decentralized identity frameworks: the reliance on active internet connections to check credential revocation status. By combining ephemeral cryptographic keys, time-bounded JSON Web Signatures (JWS), and Opportunistic Synchronization, this system allows physical security checkpoints to cryptographically verify Verifiable Credentials (VCs) and their non-revocation status entirely offline.

The motivating use case is mass-scale event access control: 50,000 attendees entering a stadium where cellular connectivity collapses under congestion. Ticket holders obtain a time-bounded Admission Pass before the event; turnstile verifiers cryptographically authenticate the pass and the ticket entirely offline during peak crowd flow, enforcing both integrity and the event-scoped validity window.

This component is the **Verifier Mobile Application**: the physical terminal operated by security personnel at the venue entrance. It is part of a four-component system:
- [Cryptographic Engine Library](https://github.com/AndreaPinonRattia/Thesis-offline-verification-lib)
- [Issuer REST API](https://github.com/AndreaPinonRattia/Thesis-issuer-api)
- [Holder Mobile Wallet](https://github.com/AndreaPinonRattia/Thesis-holder-app)

## System Architecture

A React Native mobile application built with Expo SDK 54.0.0, acting as the physical terminal for security personnel.

* **Full Library Integration:** Consumes `verifyOfflinePresentation()` from the cryptographic engine via a custom Metro resolver, since all verifier-side cryptographic operations in the library use Hermes-compatible pure-JavaScript implementations.
* **Custom Metro Bundler Configuration:** A `metro.config.js` with a custom `resolveRequest` resolver that remaps `.js` extension imports to `.ts` source files within the library, enabling Metro to consume the TypeScript source directly without a separate build step.
* **Opportunistic Synchronization:** When online, the app resolves the trusted Issuer's DID Document from the Ethereum blockchain via Infura and persists it in `AsyncStorage`. When offline, a custom registry intercepts `did-resolver` network requests and queries this local cache.
* **Native QR Scanning:** Integrates `expo-camera` (`CameraView`) to access the device's hardware barcode scanner, restricted to QR code types only for optimal performance.
* **Single-Use Token Enforcement:** A `db.ts` module backed by `expo-sqlite` persists a SHA-256 digest of every verified JWS payload in a local SQLite database. Before cryptographic verification begins, the digest is looked up; if already present, access is denied immediately with a dedicated **Token Already Used** screen. The digest is committed only after successful verification, ensuring a failed presentation cannot consume a valid token.
* **Timestamp Freshness Enforcement:** The verifier extracts the `ts` field from the scanned JWS payload and rejects any presentation where the current slot differs by more than one unit (~10–20 s), throwing a `StalePresentationError`. This removes the need for prior coordination between the holder and the verifier.
* **Platform-Aware UI:** A single-screen state machine (idle → verifying → valid / used / invalid) providing clear visual feedback for access control decisions.

## Protocol Workflows

### Phase 2: Venue Entry and Verification (Offline, at the turnstile)

1. As a pre-requisite, the app must have previously synced the trusted Issuer's DID Document from the Ethereum blockchain via Infura. It is persisted in `AsyncStorage` and served offline from that point.
2. The security officer scans the Holder's QR code via the device camera.
3. The app computes a SHA-256 digest of the scanned payload and checks the local SQLite registry. If already present, access is denied immediately (**Token Already Used**).
4. The app calls `verifyOfflinePresentation()` from the cryptographic library, which:
   - Parses the outer JWS and verifies the Holder's ephemeral P-256 signature
   - Rejects presentations with a stale timestamp slot (older than ~10–20 s)
   - Validates the inner Issuer signature against the locally cached DID Document
   - Checks the Admission Pass clock bounds (`nbf` / `exp`)
   - Recalculates the SHA-256 payload hash and compares it to the Issuer's digest
5. If all checks pass, the digest is committed to SQLite and the UI transitions to **ENTRY GRANTED**.
6. If any check fails, the UI transitions to **ACCESS DENIED** with the specific failure reason.

## Repository Skeleton

```text
verifier_app/
├── assets/              # App icons and splash screen assets
├── App.tsx              # Main application: QR scanner, online sync, offline verify
├── db.ts                # SQLite token registry: single-use enforcement via SHA-256 digest
├── index.ts             # Expo entry point
├── metro.config.js      # Custom Metro bundler config for library TS resolution
├── babel.config.js      # Babel preset for Expo
├── app.json             # Expo application manifest and plugin configuration
└── package.json
```

## Installation & Running

```bash
git clone https://github.com/Andrea8victoria/verifier-app.git
cd verifier-app
npm install
npm start              # start Expo dev server
npm run android        # run on Android emulator or physical device
```

## Standards & Implementation Details

* **Identity and Credential Standards:** W3C Verifiable Credentials (VC) and Verifiable Presentations (VP). Decentralized Identifiers (DIDs), specifically the `did:ethr` method.
* **Cryptographic Standards:** JSON Web Signature (JWS) and JSON Web Tokens (JWT). ECDSA using `secp256k1` and `P-256` (ES256).
* **Core Libraries:**
  * `offline-verification-lib` — Cryptographic engine.
  * `did-resolver` ^5.0.1 — DID Document resolution interface.
  * `ethr-did-resolver` ^13.0.0 — DID Document resolution via Infura (Ethereum).
* **Mobile Application:**
  * React Native 0.81.5 with React 19.1.0 and Expo SDK 54.0.0.
  * Hermes JavaScript engine.
  * `expo-camera` ~17.0.10 — native hardware QR code scanning (`CameraView`).
  * `expo-sqlite` ~16.0.10 — persistent local storage of verified token digests (single-use enforcement).
  * `@react-native-async-storage/async-storage` 2.2.0 — persistent offline caching of DID Documents.
  * TypeScript ~5.9.2.
