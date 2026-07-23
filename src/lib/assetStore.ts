// Asset Store for managing extracted files from ChatGPT zip exports
// Stores blob URLs for images and audio files mapped by their asset_pointer

import { create } from 'zustand';

export interface AssetInfo {
    blobUrl: string;
    mimeType: string;
    fileName: string;
    size: number;
}

// Map of asset_pointer to asset info
// The asset_pointer format is: file-service://file-<hash>
// The file in the zip is at: <root>/<conversation-id>/<type>/file_<hash>-<uuid>.<ext>
// We need to match by the hash part

interface AssetStoreState {
    // Map from asset_pointer (e.g., "file-service://file-abc123") to AssetInfo
    assets: Map<string, AssetInfo>;
    // Map from file hash (extracted from filename) to AssetInfo for lookup
    assetsByHash: Map<string, AssetInfo>;
    // Whether assets are loaded
    hasAssets: boolean;

    // Actions
    addAsset: (assetPointer: string, fileHash: string, info: AssetInfo) => void;
    addAssets: (entries: Array<{ assetPointer: string; fileHash: string; info: AssetInfo }>) => void;
    getAsset: (assetPointer: string) => AssetInfo | undefined;
    getAssetByHash: (hash: string) => AssetInfo | undefined;
    clearAssets: () => void;
    setHasAssets: (hasAssets: boolean) => void;
}

export const useAssetStore = create<AssetStoreState>((set, get) => ({
    assets: new Map(),
    assetsByHash: new Map(),
    hasAssets: false,

    addAsset: (assetPointer, fileHash, info) => {
        set((state) => {
            const newAssets = new Map(state.assets);
            const newAssetsByHash = new Map(state.assetsByHash);
            newAssets.set(assetPointer, info);
            newAssetsByHash.set(fileHash, info);
            return { assets: newAssets, assetsByHash: newAssetsByHash, hasAssets: true };
        });
    },

    addAssets: (entries) => {
        set((state) => {
            const newAssets = new Map(state.assets);
            const newAssetsByHash = new Map(state.assetsByHash);
            for (const { assetPointer, fileHash, info } of entries) {
                newAssets.set(assetPointer, info);
                newAssetsByHash.set(fileHash, info);
            }
            return { assets: newAssets, assetsByHash: newAssetsByHash, hasAssets: entries.length > 0 };
        });
    },

    getAsset: (assetPointer) => {
        // First try direct lookup
        const direct = get().assets.get(assetPointer);
        if (direct) return direct;

        // Extract identifier from asset_pointer and try hash lookup
        // Format 1: file-service://file-<id>
        // Format 2: sediment://file_<hash> or sediment://<something>#file_<hash>#<something>

        // Try file-service format: file-service://file-<id>
        let idMatch = assetPointer.match(/file-service:\/\/file-([a-zA-Z0-9]+)/i);
        if (idMatch) {
            const result = get().assetsByHash.get(idMatch[1]);
            if (result) return result;
        }

        // Try sediment format with file_ prefix: sediment://...file_<hash>...
        idMatch = assetPointer.match(/file_([a-f0-9]+)/i);
        if (idMatch) {
            const result = get().assetsByHash.get(idMatch[1]);
            if (result) return result;
        }

        // Try any file- prefix pattern
        idMatch = assetPointer.match(/file-([a-zA-Z0-9]+)/i);
        if (idMatch) {
            const result = get().assetsByHash.get(idMatch[1]);
            if (result) return result;
        }

        return undefined;
    },

    getAssetByHash: (hash) => {
        return get().assetsByHash.get(hash);
    },

    clearAssets: () => {
        // Revoke all blob URLs to free memory
        const { assets } = get();
        for (const info of assets.values()) {
            URL.revokeObjectURL(info.blobUrl);
        }
        set({ assets: new Map(), assetsByHash: new Map(), hasAssets: false });
    },

    setHasAssets: (hasAssets) => set({ hasAssets })
}));

// Helper to extract all possible identifiers from a zip file path
// Returns an array of possible identifiers to match against asset pointers
// Zip paths look like:
// - <root>/<conversation-id>/image/file_<hash>-<uuid>.<ext>
// - <root>/dalle-generations/file-<alphanumeric-id>-<uuid>.<ext>
// - <root>/file_<hash>-sanitized.<ext>
export function extractFileIdentifiers(zipPath: string): string[] {
    const fileName = zipPath.split('/').pop();
    if (!fileName) return [];

    const identifiers: string[] = [];

    // Format 1: file_<hex-hash>-<something>.<ext> (e.g., file_0000000075c871f4ba3f5392c5df2610-sanitized.png)
    const hexHashMatch = fileName.match(/^file_([a-f0-9]+)-/i);
    if (hexHashMatch) {
        identifiers.push(hexHashMatch[1]);
    }

    // Format 2: file-<alphanumeric-id>-<uuid>.<ext> (e.g., file-1kdD72hxDYNtr5F2QdjkrSgT-<uuid>.webp)
    // The alphanumeric ID is what appears in file-service://file-<id>
    const alphanumMatch = fileName.match(/^file-([a-zA-Z0-9]+)-/i);
    if (alphanumMatch) {
        identifiers.push(alphanumMatch[1]);
    }

    // Also add the full filename without extension as a fallback identifier
    const baseName = fileName.replace(/\.[^.]+$/, '');
    if (baseName.startsWith('file_') || baseName.startsWith('file-')) {
        identifiers.push(baseName);
    }

    return identifiers;
}

// Legacy function for backwards compatibility
export function extractFileHash(zipPath: string): string | null {
    const identifiers = extractFileIdentifiers(zipPath);
    return identifiers.length > 0 ? identifiers[0] : null;
}

// Helper to get MIME type from file extension
export function getMimeType(fileName: string): string {
    const ext = fileName.split('.').pop()?.toLowerCase();
    switch (ext) {
        case 'png':
            return 'image/png';
        case 'jpg':
        case 'jpeg':
            return 'image/jpeg';
        case 'gif':
            return 'image/gif';
        case 'webp':
            return 'image/webp';
        case 'svg':
            return 'image/svg+xml';
        case 'wav':
            return 'audio/wav';
        case 'mp3':
            return 'audio/mpeg';
        case 'ogg':
            return 'audio/ogg';
        case 'webm':
            return 'audio/webm';
        case 'pdf':
            return 'application/pdf';
        case 'json':
            return 'application/json';
        case 'txt':
            return 'text/plain';
        case 'md':
            return 'text/markdown';
        default:
            return 'application/octet-stream';
    }
}

// Selector hooks
export const useHasAssets = () => useAssetStore((state) => state.hasAssets);
export const useGetAsset = () => useAssetStore((state) => state.getAsset);
