// File Import Component with Drag & Drop
// Supports both .json files and .zip exports with embedded assets

import { useCallback, useState, useRef } from 'react';
import { Upload, CheckCircle, AlertCircle, Loader2, Archive } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/lib/store';
import { db, type StoredConversation, type StoredMessage } from '@/lib/database';
import { useAssetStore, extractFileIdentifiers, getMimeType, type AssetInfo } from '@/lib/assetStore';
import { clearAnalyticsCache } from '@/lib/analytics';
import type { WorkerResponse } from '@/lib/parserWorker';
import JSZip from 'jszip';

interface FileImportProps {
    onComplete?: () => void;
}

export function FileImport({ onComplete }: FileImportProps) {
    const [isDragOver, setIsDragOver] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);
    const [importedAssets, setImportedAssets] = useState<number>(0);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const workerRef = useRef<Worker | null>(null);

    const { isLoading, loadingProgress, loadingPhase, setLoadingState, setHasData } = useAppStore();
    const { addAssets, clearAssets, setHasAssets } = useAssetStore();

    // Process JSON buffer (used by both direct JSON and zip extraction)
    // isZipMode adjusts progress scaling and doesn't complete loading (caller handles that)
    const processJsonBuffer = useCallback(async (buffer: ArrayBuffer, isZipMode = false): Promise<void> => {
        return new Promise<void>((resolve, reject) => {
            const workerCode = `${getWorkerCode()}`;
            const blob = new Blob([workerCode], { type: 'application/javascript' });
            const workerUrl = URL.createObjectURL(blob);
            const worker = new Worker(workerUrl);
            workerRef.current = worker;

            worker.onmessage = async (event: MessageEvent<WorkerResponse>) => {
                const { type, progress, phase, conversations, messages, error: workerError } = event.data;

                if (type === 'progress') {
                    if (isZipMode) {
                        // Scale progress for zip files (15-85 range, leave room for assets)
                        const scaledProgress = 15 + Math.floor((progress || 0) * 0.70);
                        setLoadingState(true, scaledProgress, phase || 'Processing...');
                    } else {
                        setLoadingState(true, progress || 0, phase || 'Processing...');
                    }
                } else if (type === 'complete' && conversations && messages) {
                    if (isZipMode) {
                        setLoadingState(true, 85, 'Saving to database...');
                    } else {
                        setLoadingState(true, 95, 'Saving to database...');
                    }

                    try {
                        await saveToDatabase(conversations, messages);
                        clearAnalyticsCache(); // Clear cached analytics on new data
                        setHasData(true);
                        worker.terminate();
                        URL.revokeObjectURL(workerUrl);
                        workerRef.current = null;
                        resolve();
                    } catch (dbError) {
                        worker.terminate();
                        URL.revokeObjectURL(workerUrl);
                        workerRef.current = null;
                        reject(dbError);
                    }
                } else if (type === 'error') {
                    worker.terminate();
                    URL.revokeObjectURL(workerUrl);
                    workerRef.current = null;
                    reject(new Error(workerError || 'Unknown parsing error'));
                }
            };

            worker.onerror = (event) => {
                URL.revokeObjectURL(workerUrl);
                workerRef.current = null;
                reject(new Error(`Worker error: ${event.message}`));
            };

            worker.postMessage({ type: 'parse', data: buffer }, [buffer]);
        });
    }, [setLoadingState, setHasData]);

    // Process a zip file containing conversations.json and assets
    const processZipFile = useCallback(async (file: File) => {
        setError(null);
        setSuccess(false);
        setImportedAssets(0);
        setLoadingState(true, 0, 'Reading zip file...');

        try {
            const zip = await JSZip.loadAsync(file);

            setLoadingState(true, 5, 'Searching for conversations.json...');

            // Find conversations.json - it may be in the root or in a subfolder
            let conversationsFilePath: string | null = null;

            zip.forEach((relativePath, zipEntry) => {
                // Match exactly "conversations.json" at root or "*/conversations.json" in a subfolder
                // This avoids matching "shared_conversations.json" or other similar files
                const fileName = relativePath.split('/').pop();
                if (fileName === 'conversations.json' && !zipEntry.dir) {
                    // Prefer the shortest path (root level) if multiple found
                    if (!conversationsFilePath || relativePath.length < conversationsFilePath.length) {
                        conversationsFilePath = relativePath;
                    }
                }
            });

            if (!conversationsFilePath) {
                throw new Error('Could not find conversations.json in the zip file');
            }


            const conversationsFile = zip.file(conversationsFilePath);
            if (!conversationsFile) {
                throw new Error('Could not read conversations.json from the zip file');
            }

            setLoadingState(true, 10, 'Extracting conversations.json...');

            // Extract and parse conversations.json
            const conversationsJson = await conversationsFile.async('string');

            setLoadingState(true, 15, 'Processing conversations...');

            // Parse conversations using the worker (isZipMode = true)
            // Create a proper ArrayBuffer that can be transferred
            const encoded = new TextEncoder().encode(conversationsJson);
            const buffer = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);

            try {
                await processJsonBuffer(buffer, true);
            } catch (err) {
                console.error('[ZIP Import] processJsonBuffer failed:', err);
                throw err;
            }

            // Now extract assets (images, audio)
            setLoadingState(true, 90, 'Extracting assets...');

            const assetEntries: Array<{ assetPointer: string; fileHash: string; info: AssetInfo }> = [];
            const assetFiles: JSZip.JSZipObject[] = [];

            // Collect all asset files (images and audio)
            zip.forEach((relativePath, zipEntry) => {
                if (zipEntry.dir) return;

                const lowerPath = relativePath.toLowerCase();
                const isImage = lowerPath.includes('/image/') ||
                    lowerPath.endsWith('.png') ||
                    lowerPath.endsWith('.jpg') ||
                    lowerPath.endsWith('.jpeg') ||
                    lowerPath.endsWith('.gif') ||
                    lowerPath.endsWith('.webp');
                const isAudio = lowerPath.includes('/audio/') ||
                    lowerPath.endsWith('.wav') ||
                    lowerPath.endsWith('.mp3') ||
                    lowerPath.endsWith('.ogg');

                if (isImage || isAudio) {
                    assetFiles.push(zipEntry);
                }
            });

            // Extract assets and create blob URLs
            let extractedCount = 0;
            for (const assetFile of assetFiles) {
                try {
                    const identifiers = extractFileIdentifiers(assetFile.name);
                    if (identifiers.length === 0) continue;

                    const data = await assetFile.async('blob');
                    const fileName = assetFile.name.split('/').pop() || 'unknown';
                    const mimeType = getMimeType(fileName);
                    const blobUrl = URL.createObjectURL(data);

                    const assetInfo: AssetInfo = {
                        blobUrl,
                        mimeType,
                        fileName,
                        size: data.size
                    };

                    // Add entry for each possible identifier
                    // The first identifier is the primary one
                    for (const identifier of identifiers) {
                        // Create the asset_pointer format used in conversations
                        const assetPointer = `file-service://file-${identifier}`;

                        assetEntries.push({
                            assetPointer,
                            fileHash: identifier,
                            info: assetInfo
                        });
                    }

                    extractedCount++;

                    // Update progress periodically
                    if (extractedCount % 10 === 0) {
                        const progress = 90 + Math.floor((extractedCount / assetFiles.length) * 8);
                        setLoadingState(true, progress, `Extracted ${extractedCount} of ${assetFiles.length} assets...`);
                    }
                } catch (err) {
                    console.warn('Failed to extract asset:', assetFile.name, err);
                }
            }

            // Add all assets to the store at once
            if (assetEntries.length > 0) {
                clearAssets(); // Clear any previous assets
                addAssets(assetEntries);
                setHasAssets(true);
            }

            setImportedAssets(extractedCount);
            setLoadingState(false, 100, 'Complete!');
            setSuccess(true);

        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to process zip file');
            setLoadingState(false);
        }
    }, [setLoadingState, clearAssets, addAssets, setHasAssets, processJsonBuffer]);

    const processFile = useCallback(async (file: File) => {
        // Detect file type and process accordingly
        const isZip = file.name.endsWith('.zip') || file.type === 'application/zip' || file.type === 'application/x-zip-compressed';

        if (isZip) {
            await processZipFile(file);
            onComplete?.();
            return;
        }

        // Process as JSON file
        setError(null);
        setSuccess(false);
        setImportedAssets(0);
        setLoadingState(true, 0, 'Reading file...');

        try {
            // Read file as ArrayBuffer for large file support
            const buffer = await file.arrayBuffer();

            setLoadingState(true, 5, 'Starting parser...');

            // Create inline worker for parsing
            const workerCode = `
        ${getWorkerCode()}
      `;

            const blob = new Blob([workerCode], { type: 'application/javascript' });
            const workerUrl = URL.createObjectURL(blob);
            const worker = new Worker(workerUrl);
            workerRef.current = worker;

            worker.onmessage = async (event: MessageEvent<WorkerResponse>) => {
                const { type, progress, phase, conversations, messages, error: workerError } = event.data;

                if (type === 'progress') {
                    setLoadingState(true, progress || 0, phase || 'Processing...');
                } else if (type === 'complete' && conversations && messages) {
                    setLoadingState(true, 95, 'Saving to database...');

                    try {
                        // Save to IndexedDB in batches
                        await saveToDatabase(conversations, messages);

                        clearAnalyticsCache(); // Clear cached analytics on new data
                        setLoadingState(false, 100, 'Complete!');
                        setSuccess(true);
                        setHasData(true);

                        // Cleanup
                        worker.terminate();
                        URL.revokeObjectURL(workerUrl);
                        workerRef.current = null;

                        onComplete?.();
                    } catch (dbError) {
                        setError(dbError instanceof Error ? dbError.message : 'Database error');
                        setLoadingState(false);
                    }
                } else if (type === 'error') {
                    setError(workerError || 'Unknown parsing error');
                    setLoadingState(false);
                    worker.terminate();
                    URL.revokeObjectURL(workerUrl);
                    workerRef.current = null;
                }
            };

            worker.onerror = (event) => {
                setError(`Worker error: ${event.message}`);
                setLoadingState(false);
                URL.revokeObjectURL(workerUrl);
                workerRef.current = null;
            };

            // Send file buffer to worker
            worker.postMessage({ type: 'parse', data: buffer }, [buffer]);

        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to read file');
            setLoadingState(false);
        }
    }, [setLoadingState, setHasData, onComplete, processZipFile]);

    const handleDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOver(false);

        const file = e.dataTransfer.files[0];
        const isValidFile = file && (file.name.endsWith('.json') || file.name.endsWith('.zip'));
        if (isValidFile) {
            processFile(file);
        } else {
            setError('Please drop a JSON or ZIP file');
        }
    }, [processFile]);

    const handleDragOver = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        setIsDragOver(true);
    }, []);

    const handleDragLeave = useCallback(() => {
        setIsDragOver(false);
    }, []);

    const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            processFile(file);
        }
    }, [processFile]);

    const handleClick = useCallback(() => {
        fileInputRef.current?.click();
    }, []);

    return (
        <Card className="w-full max-w-2xl mx-auto">
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Archive className="h-5 w-5" />
                    Import ChatGPT Export
                </CardTitle>
                <CardDescription>
                    Upload your ChatGPT export - either a ZIP file with images/audio or conversations.json.
                    For best results, upload the complete ZIP export to see actual images.
                </CardDescription>
            </CardHeader>
            <CardContent>
                {isLoading ? (
                    <div className="space-y-4">
                        <div className="flex items-center gap-3">
                            <Loader2 className="h-5 w-5 animate-spin text-primary" />
                            <span className="text-sm text-muted-foreground">{loadingPhase}</span>
                        </div>
                        <Progress value={loadingProgress} className="h-2" />
                        <p className="text-xs text-muted-foreground text-center">
                            {loadingProgress}% complete
                        </p>
                    </div>
                ) : success ? (
                    <div className="flex flex-col items-center gap-4 py-8">
                        <CheckCircle className="h-12 w-12 text-green-500" />
                        <p className="text-lg font-medium">Import Successful!</p>
                        <p className="text-sm text-muted-foreground">
                            Your conversations are ready to explore.
                        </p>
                        {importedAssets > 0 && (
                            <p className="text-sm text-muted-foreground">
                                {importedAssets} images/audio files imported.
                            </p>
                        )}
                    </div>
                ) : (
                    <>
                        <div
                            onClick={handleClick}
                            onDrop={handleDrop}
                            onDragOver={handleDragOver}
                            onDragLeave={handleDragLeave}
                            className={`
                border-2 border-dashed rounded-lg p-12 text-center cursor-pointer
                transition-colors duration-200
                ${isDragOver
                                    ? 'border-primary bg-primary/5'
                                    : 'border-muted-foreground/25 hover:border-primary/50 hover:bg-muted/50'
                                }
              `}
                        >
                            <Upload className={`h-12 w-12 mx-auto mb-4 ${isDragOver ? 'text-primary' : 'text-muted-foreground'}`} />
                            <p className="text-lg font-medium mb-2">
                                {isDragOver ? 'Drop file here' : 'Drop your ZIP or JSON file here'}
                            </p>
                            <p className="text-sm text-muted-foreground mb-4">
                                ZIP files include images and audio • JSON for conversations only
                            </p>
                            <Button variant="outline" size="sm">
                                Select File
                            </Button>
                        </div>

                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".json,.zip"
                            onChange={handleFileSelect}
                            className="hidden"
                        />

                        {error && (
                            <div className="flex items-center gap-2 mt-4 p-3 bg-destructive/10 border border-destructive/20 rounded-lg">
                                <AlertCircle className="h-5 w-5 text-destructive" />
                                <span className="text-sm text-destructive">{error}</span>
                            </div>
                        )}
                    </>
                )}
            </CardContent>
        </Card>
    );
}

// Save parsed data to IndexedDB
async function saveToDatabase(
    conversations: StoredConversation[],
    messages: StoredMessage[]
): Promise<void> {
    const BATCH_SIZE = 100;

    // Clear existing data
    await db.conversations.clear();
    await db.messages.clear();

    // Save conversations in batches
    for (let i = 0; i < conversations.length; i += BATCH_SIZE) {
        const batch = conversations.slice(i, i + BATCH_SIZE);
        await db.conversations.bulkPut(batch);
    }

    // Save messages in batches
    for (let i = 0; i < messages.length; i += BATCH_SIZE) {
        const batch = messages.slice(i, i + BATCH_SIZE);
        await db.messages.bulkPut(batch);
    }

    // Update settings
    await db.settings.put({
        id: 'main',
        lastImportDate: Date.now(),
        totalConversations: conversations.length,
        totalMessages: messages.length,
        dataVersion: 1
    });
}

// Get worker code as string
function getWorkerCode(): string {
    return `
    function extractMessageText(message) {
      const content = message.content;
      if (!content) return '';

      switch (content.content_type) {
        case 'text':
        case 'multimodal_text':
          return (content.parts || [])
            .map(p => {
              if (typeof p === 'string') return p;
              if (p && typeof p === 'object' && p.content_type === 'audio_transcription' && p.text) {
                return p.text;
              }
              return '';
            })
            .filter(t => t.length > 0)
            .join('\\n');
        case 'code':
          return content.text || '';
        case 'thoughts':
          return (content.thoughts || []).map(t => t.content).join('\\n');
        case 'reasoning_recap':
          return content.recap || '';
        case 'execution_output':
          return content.text || '';
        case 'tether_browsing_display':
          return content.result || '';
        case 'tether_quote':
          return (content.title || '') + ': ' + (content.text || '');
        default:
          return '';
      }
    }

    function countWords(text) {
      return text.trim().split(/\\s+/).filter(w => w.length > 0).length;
    }

    function parseConversationForStorage(conv) {
      const messages = Object.values(conv.mapping)
        .filter(node => node.message !== null)
        .map(node => node.message);

      const userMessages = messages.filter(m => m.author.role === 'user');
      const assistantMessages = messages.filter(m => m.author.role === 'assistant');

      let totalWordCount = 0;
      let hasThinking = false;
      let thinkingDuration = 0;
      let hasWebSearch = false;
      let hasCodeExecution = false;

      for (const msg of messages) {
        totalWordCount += countWords(extractMessageText(msg));

        if (msg.content && msg.content.content_type === 'thoughts') {
          hasThinking = true;
        }
        if (msg.metadata && msg.metadata.finished_duration_sec) {
          thinkingDuration += msg.metadata.finished_duration_sec;
        }
        if (msg.metadata && (msg.metadata.search_result_groups?.length || msg.metadata.search_queries?.length)) {
          hasWebSearch = true;
        }
        if (msg.author.role === 'tool' && msg.author.name?.includes('python')) {
          hasCodeExecution = true;
        }
        if (msg.content && msg.content.content_type === 'execution_output') {
          hasCodeExecution = true;
        }
      }

      const branchCount = Object.values(conv.mapping)
        .filter(node => node.children.length > 1).length;

      let maxDepth = 0;
      const calculateDepth = (nodeId, depth) => {
        maxDepth = Math.max(maxDepth, depth);
        const node = conv.mapping[nodeId];
        if (node) {
          for (const childId of node.children) {
            calculateDepth(childId, depth + 1);
          }
        }
      };

      const rootNode = Object.values(conv.mapping).find(n => n.parent === null);
      if (rootNode) {
        calculateDepth(rootNode.id, 0);
      }

      return {
        id: conv.id || conv.conversation_id || crypto.randomUUID(),
        title: conv.title || 'Untitled',
        createTime: conv.create_time * 1000,
        updateTime: conv.update_time * 1000,
        model: conv.default_model_slug || 'unknown',
        gizmoId: conv.gizmo_id || null,
        isArchived: conv.is_archived || false,
        isStarred: conv.is_starred || false,
        messageCount: messages.length,
        userMessageCount: userMessages.length,
        assistantMessageCount: assistantMessages.length,
        wordCount: totalWordCount,
        branchCount,
        maxDepth,
        hasThinking,
        thinkingDuration,
        hasWebSearch,
        hasCodeExecution,
        rawData: JSON.stringify(conv)
      };
    }

    function parseMessagesForStorage(conv) {
      const conversationId = conv.id || conv.conversation_id || '';

      return Object.values(conv.mapping)
        .filter(node => node.message !== null)
        .map(node => {
          const msg = node.message;
          const text = extractMessageText(msg);

          return {
            id: conversationId + '_' + msg.id,
            conversationId,
            role: msg.author.role,
            content: text,
            createTime: msg.create_time ? msg.create_time * 1000 : null,
            model: msg.metadata?.model_slug || null,
            parentId: node.parent,
            hasChildren: node.children.length > 0,
            contentType: msg.content ? msg.content.content_type : 'unknown',
            wordCount: countWords(text)
          };
        });
    }

    self.onmessage = async (event) => {
      const { type, data } = event.data;

      if (type === 'parse' && data) {
        try {
          self.postMessage({
            type: 'progress',
            progress: 0,
            phase: 'Parsing JSON...'
          });

          let jsonString;
          if (data instanceof ArrayBuffer) {
            const decoder = new TextDecoder('utf-8');
            jsonString = decoder.decode(data);
          } else {
            jsonString = data;
          }

          self.postMessage({
            type: 'progress',
            progress: 10,
            phase: 'Parsing JSON structure...'
          });

          const conversations = JSON.parse(jsonString);

          if (!Array.isArray(conversations)) {
            throw new Error('Invalid format: expected an array of conversations');
          }

          // Debug: log first conversation structure
          if (conversations.length > 0) {
          }

          // Check if conversations have the required mapping property
          if (conversations.length > 0 && !conversations[0].mapping) {
            throw new Error('Invalid conversation format: conversations.json appears to be a summary file without message content. Please export the full conversations from ChatGPT or use the standalone conversations.json file that contains the mapping property.');
          }

          self.postMessage({
            type: 'progress',
            progress: 20,
            phase: 'Processing ' + conversations.length + ' conversations...'
          });

          const storedConversations = [];
          const storedMessages = [];
          const BATCH_SIZE = 100;

          for (let i = 0; i < conversations.length; i++) {
            const conv = conversations[i];

            try {
              const stored = parseConversationForStorage(conv);
              storedConversations.push(stored);

              const messages = parseMessagesForStorage(conv);
              storedMessages.push(...messages);
            } catch (error) {
              console.warn('Failed to parse conversation ' + i + ':', error);
            }

            if (i % BATCH_SIZE === 0 || i === conversations.length - 1) {
              const progress = 20 + Math.floor((i / conversations.length) * 70);
              self.postMessage({
                type: 'progress',
                progress,
                phase: 'Processed ' + (i + 1) + ' of ' + conversations.length + ' conversations...'
              });
            }
          }

          self.postMessage({
            type: 'complete',
            conversations: storedConversations,
            messages: storedMessages
          });

        } catch (error) {
          self.postMessage({
            type: 'error',
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }
    };
  `;
}
