// Web Worker for parsing large JSON files
// This runs in a separate thread to prevent UI blocking

import type { Conversation } from '@/types/chatgpt';
import { parseConversationForStorage, parseMessagesForStorage, type StoredConversation, type StoredMessage } from './database';

export interface WorkerMessage {
    type: 'parse' | 'cancel';
    data?: ArrayBuffer | string;
}

export interface WorkerResponse {
    type: 'progress' | 'complete' | 'error';
    progress?: number;
    total?: number;
    phase?: string;
    conversations?: StoredConversation[];
    messages?: StoredMessage[];
    error?: string;
}

// Check if we're in a worker context
const isWorker = typeof self !== 'undefined' && typeof Window === 'undefined';

if (isWorker) {
    self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
        const { type, data } = event.data;

        if (type === 'parse' && data) {
            try {
                await parseData(data);
            } catch (error) {
                self.postMessage({
                    type: 'error',
                    error: error instanceof Error ? error.message : 'Unknown error'
                } as WorkerResponse);
            }
        }
    };
}

async function parseData(data: ArrayBuffer | string): Promise<void> {
    // Phase 1: Parse JSON
    self.postMessage({
        type: 'progress',
        progress: 0,
        total: 100,
        phase: 'Parsing JSON...'
    } as WorkerResponse);

    let jsonString: string;
    if (data instanceof ArrayBuffer) {
        const decoder = new TextDecoder('utf-8');
        jsonString = decoder.decode(data);
    } else {
        jsonString = data;
    }

    self.postMessage({
        type: 'progress',
        progress: 10,
        total: 100,
        phase: 'Parsing JSON structure...'
    } as WorkerResponse);

    const conversations: Conversation[] = JSON.parse(jsonString);

    if (!Array.isArray(conversations)) {
        throw new Error('Invalid format: expected an array of conversations');
    }

    self.postMessage({
        type: 'progress',
        progress: 20,
        total: 100,
        phase: `Processing ${conversations.length} conversations...`
    } as WorkerResponse);

    // Phase 2: Process conversations
    const storedConversations: StoredConversation[] = [];
    const storedMessages: StoredMessage[] = [];

    const BATCH_SIZE = 100;

    for (let i = 0; i < conversations.length; i++) {
        const conv = conversations[i];

        try {
            const stored = parseConversationForStorage(conv);
            storedConversations.push(stored);

            const messages = parseMessagesForStorage(conv);
            storedMessages.push(...messages);
        } catch (error) {
            console.warn(`Failed to parse conversation ${i}:`, error);
        }

        // Report progress every batch
        if (i % BATCH_SIZE === 0 || i === conversations.length - 1) {
            const progress = 20 + Math.floor((i / conversations.length) * 70);
            self.postMessage({
                type: 'progress',
                progress,
                total: 100,
                phase: `Processed ${i + 1} of ${conversations.length} conversations...`
            } as WorkerResponse);
        }
    }

    self.postMessage({
        type: 'progress',
        progress: 95,
        total: 100,
        phase: 'Finalizing...'
    } as WorkerResponse);

    // Phase 3: Return results
    self.postMessage({
        type: 'complete',
        conversations: storedConversations,
        messages: storedMessages
    } as WorkerResponse);
}

// Create worker instance for use in main thread
export function createParserWorker(): Worker {
    // Create a blob URL for the worker
    const workerCode = `
    const parseConversationForStorage = ${parseConversationForStorage.toString()};
    const parseMessagesForStorage = ${parseMessagesForStorage.toString()};
    const extractMessageText = ${extractMessageTextSource};
    const countWords = ${countWordsSource};

    self.onmessage = async (event) => {
      const { type, data } = event.data;

      if (type === 'parse' && data) {
        try {
          await parseData(data);
        } catch (error) {
          self.postMessage({
            type: 'error',
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }
    };

    async function parseData(data) {
      self.postMessage({
        type: 'progress',
        progress: 0,
        total: 100,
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
        total: 100,
        phase: 'Parsing JSON structure...'
      });

      const conversations = JSON.parse(jsonString);

      if (!Array.isArray(conversations)) {
        throw new Error('Invalid format: expected an array of conversations');
      }

      self.postMessage({
        type: 'progress',
        progress: 20,
        total: 100,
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
            total: 100,
            phase: 'Processed ' + (i + 1) + ' of ' + conversations.length + ' conversations...'
          });
        }
      }

      self.postMessage({
        type: 'progress',
        progress: 95,
        total: 100,
        phase: 'Finalizing...'
      });

      self.postMessage({
        type: 'complete',
        conversations: storedConversations,
        messages: storedMessages
      });
    }
  `;

    const blob = new Blob([workerCode], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);

    // Clean up blob URL when worker is terminated
    const originalTerminate = worker.terminate.bind(worker);
    worker.terminate = () => {
        URL.revokeObjectURL(url);
        originalTerminate();
    };

    return worker;
}

// Source code strings for worker
const extractMessageTextSource = `function extractMessageText(message) {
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
}`;

const countWordsSource = `function countWords(text) {
  return text.trim().split(/\\s+/).filter(w => w.length > 0).length;
}`;
